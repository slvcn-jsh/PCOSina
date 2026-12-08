"""Mutation/negative fixtures test transport boundaries, not just happy hashes."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import pcosina_showcase as package


class ProducerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.area = package.ROOT / "output/phase6"
        cls.area.mkdir(parents=True, exist_ok=True)
        cls.session = tempfile.TemporaryDirectory(prefix="tests-", dir=cls.area)
        cls.original = Path(cls.session.name) / "original"
        cls.result = package.export(package.ROOT, cls.original)

    @classmethod
    def tearDownClass(cls):
        cls.session.cleanup()

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="case-", dir=self.session.name)
        self.work = Path(self.temp.name)
        self.fixture = self.work / "fixture"
        shutil.copytree(self.original, self.fixture)

    def tearDown(self):
        self.temp.cleanup()

    def manifest(self):
        return json.loads((self.fixture / "manifest.json").read_bytes())

    def write_manifest(self, manifest):
        (self.fixture / "manifest.json").write_bytes(package.json_bytes(manifest))

    def rehash(self, name):
        manifest = self.manifest()
        for row in manifest["files"]:
            if row["sourcePath"] == name:
                row.update(package.identity((self.fixture / name).read_bytes()))
        self.write_manifest(manifest)

    def test_raw_repeat_assembly_matches_every_control_and_payload(self):
        repeat = self.work / "repeat"
        self.assertEqual(package.export(package.ROOT, repeat), self.result)
        for file in self.original.rglob("*"):
            if file.is_file():
                self.assertEqual(file.read_bytes(), (repeat / file.relative_to(self.original)).read_bytes())
        self.assertEqual(package.verify(repeat)["payloadCount"], 9)

    def test_existing_output_and_its_sentinel_are_preserved(self):
        (self.fixture / "sentinel").write_bytes(b"keep")
        with self.assertRaisesRegex(ValueError, "already exists"):
            package.export(package.ROOT, self.fixture)
        self.assertEqual((self.fixture / "sentinel").read_bytes(), b"keep")

    def test_output_traversal_outside_delivery_area_is_refused(self):
        with self.assertRaisesRegex(ValueError, "beneath"):
            package.export(package.ROOT, self.area / ".." / "escape")

    def test_staged_validation_failure_leaves_no_output_or_stage(self):
        target = self.work / "failure"
        before = set(self.work.iterdir())
        with patch.object(package, "verify", side_effect=ValueError("injected invalid stage")):
            with self.assertRaisesRegex(ValueError, "injected"):
                package.export(package.ROOT, target)
        self.assertFalse(target.exists())
        self.assertEqual(set(self.work.iterdir()), before)

    def test_missing_and_extra_payloads_are_rejected(self):
        (self.fixture / "media/poster.jpg").unlink()
        with self.assertRaisesRegex(ValueError, "allowlist"):
            package.verify(self.fixture)
        shutil.copyfile(self.original / "media/poster.jpg", self.fixture / "media/poster.jpg")
        (self.fixture / "extra.txt").write_bytes(b"extra")
        with self.assertRaisesRegex(ValueError, "allowlist"):
            package.verify(self.fixture)

    def test_role_substitution_and_hostile_paths_are_rejected(self):
        for field, value in (("role", "poster"), ("sourcePath", "../secret"), ("portfolioPath", "/evil/file"), ("transform", "normalize")):
            with self.subTest(field=field):
                manifest = self.manifest()
                original = manifest["files"][0][field]
                manifest["files"][0][field] = value
                self.write_manifest(manifest)
                with self.assertRaises(ValueError):
                    package.verify(self.fixture)
                manifest["files"][0][field] = original
                self.write_manifest(manifest)

    def test_unknown_version_fields_and_duplicate_json_keys_are_rejected(self):
        original = (self.fixture / "manifest.json").read_bytes()
        for change in ({"schemaVersion": 2}, {"sourcePublic": False}, {"arbitrary": "field"}):
            manifest = json.loads(original)
            manifest.update(change)
            self.write_manifest(manifest)
            with self.assertRaises(ValueError):
                package.verify(self.fixture)
        (self.fixture / "manifest.json").write_bytes(original.replace(b'"schemaVersion": 1', b'"schemaVersion": 1, "schemaVersion": 1'))
        with self.assertRaisesRegex(ValueError, "Duplicate JSON"):
            package.verify(self.fixture)

    def test_crlf_bom_and_invalid_utf8_fail_even_after_rehash(self):
        name = "transcript.html"
        original = (self.original / name).read_bytes()
        for data in (original.replace(b"\n", b"\r\n"), b"\xef\xbb\xbf" + original, original + b"\xff"):
            (self.fixture / name).write_bytes(data)
            self.rehash(name)
            with self.assertRaises((ValueError, UnicodeDecodeError)):
                package.verify(self.fixture)

    def test_corrupt_media_is_rejected_even_with_self_consistent_declared_hash(self):
        name = "media/poster.jpg"
        (self.fixture / name).write_bytes(b"replacement image")
        self.rehash(name)
        with self.assertRaisesRegex(ValueError, "Approved media"):
            package.verify(self.fixture)

    def test_caption_transcript_drift_and_private_text_are_rejected_after_rehash(self):
        name = "transcript.html"
        original = (self.original / name).read_bytes()
        for data in (original.replace(b"Meal planning", b"Different words", 1), original + b"C:\\Users\\private\n"):
            (self.fixture / name).write_bytes(data)
            self.rehash(name)
            with self.assertRaises(ValueError):
                package.verify(self.fixture)

    def test_overlap_and_incomplete_narration_are_rejected(self):
        narration = json.loads((package.ROOT / "showcase/inputs/narration.json").read_bytes())
        narration["cues"][1]["start"] = 0
        with self.assertRaisesRegex(ValueError, "timing"):
            package.captions_for(narration)
        narration["cues"] = narration["cues"][:1]
        with self.assertRaisesRegex(ValueError, "Incomplete"):
            package.captions_for(narration)

    def test_source_digest_tampering_is_rejected(self):
        manifest = self.manifest()
        manifest["packageSource"]["sourceInputs"][0]["sha256"] = "0" * 64
        self.write_manifest(manifest)
        with self.assertRaisesRegex(ValueError, "digest mismatch"):
            package.verify(self.fixture)

    def test_actual_current_source_capsule_is_checked_on_request(self):
        package.verify(self.fixture, check_producer_inputs=True)
        drift = dict(self.manifest()["packageSource"], changesSha256="0" * 64)
        with patch.object(package, "source_for", return_value=drift):
            with self.assertRaisesRegex(ValueError, "Current producer input capsule"):
                package.verify(self.fixture, check_producer_inputs=True)

    def test_false_hosted_verification_is_rejected_after_rehash(self):
        name = "evidence/verification.json"
        evidence = json.loads((self.fixture / name).read_bytes())
        evidence["current"]["hostedLivePlanningVerified"] = True
        (self.fixture / name).write_bytes(package.json_bytes(evidence))
        self.rehash(name)
        with self.assertRaisesRegex(ValueError, "Unsupported deployed/live claim"):
            package.verify(self.fixture)

    def test_caption_corruption_is_rejected_after_rehash(self):
        name = "media/walkthrough.vtt"
        original = (self.fixture / name).read_bytes()
        (self.fixture / name).write_bytes(original.replace(b"00:00:00.000", b"00:00:30.000", 1))
        self.rehash(name)
        with self.assertRaisesRegex(ValueError, "Caption/narration"):
            package.verify(self.fixture)

    @unittest.skipUnless(os.name == "nt", "Windows junction case; separate from regular-file symlink gate")
    def test_real_junction_source_ancestor_and_output_refusal_preserve_sentinel(self):
        target = self.work / "junction-sentinel"
        target.mkdir()
        (target / "keep").write_bytes(b"keep")
        link = self.work / "junction"
        result = subprocess.run(["cmd", "/c", "mklink", "/J", str(link), str(target)], capture_output=True)
        if result.returncode:
            self.skipTest("Junction creation unavailable")
        try:
            with self.assertRaisesRegex(ValueError, "Link/reparse"):
                package.raw_file(self.work, "junction/keep")
            with self.assertRaisesRegex(ValueError, "Link/reparse"):
                package.export(package.ROOT, link / "output")
            with self.assertRaisesRegex(ValueError, "Link/reparse"):
                package.verify(link)
            self.assertEqual((target / "keep").read_bytes(), b"keep")
        finally:
            # Native nonrecursive unlink of this exact fixture junction only.
            os.rmdir(link)

    def test_open_gates_cannot_be_closed_in_manifest(self):
        manifest = self.manifest()
        manifest["gates"]["P7-LINUX"] = "passed"
        self.write_manifest(manifest)
        with self.assertRaisesRegex(ValueError, "gate mismatch"):
            package.verify(self.fixture)

    def test_regular_source_symlink_is_rejected_and_target_preserved(self):
        target = self.work / "sentinel"
        target.write_bytes(b"sentinel bytes")
        name = self.fixture / "media/poster.jpg"
        name.unlink()
        try:
            name.symlink_to(target)
        except OSError as error:
            self.skipTest(f"Regular-file symlink unavailable: {getattr(error, 'winerror', error.errno)}")
        with self.assertRaisesRegex(ValueError, "Link/reparse"):
            package.verify(self.fixture)
        self.assertEqual(target.read_bytes(), b"sentinel bytes")

    def test_output_directory_symlink_is_rejected_with_sentinel_preserved(self):
        target = self.work / "sentinel-directory"
        target.mkdir()
        (target / "keep").write_bytes(b"keep")
        link = self.work / "linked-output"
        try:
            link.symlink_to(target, target_is_directory=True)
        except OSError as error:
            self.skipTest(f"Directory symlink unavailable: {getattr(error, 'winerror', error.errno)}")
        with self.assertRaisesRegex(ValueError, "Link/reparse"):
            package.export(package.ROOT, link)
        self.assertEqual((target / "keep").read_bytes(), b"keep")

    def test_capsule_gitattributes_and_raw_eol_policy_are_explicit_and_scoped(self):
        paths = package.input_paths(package.ROOT)
        self.assertEqual(len(paths), 135)
        attr_out = subprocess.check_output(
            ["git", "check-attr", "text", "eol", "binary", "--", *paths],
            cwd=package.ROOT,
            text=True,
        ).splitlines()
        attrs = {}
        for line in attr_out:
            path, key, value = line.rsplit(": ", 2)
            attrs.setdefault(path, {})[key] = value
        verification = json.loads((package.ROOT / "showcase/inputs/verification.json").read_bytes())
        historical_expected = verification["historical"]["retainedInputs"]
        text_count = 0
        binary_count = 0
        historical_count = 0
        for path in paths:
            raw = (package.ROOT / path).read_bytes()
            if path.startswith("showcase/inputs/historical/"):
                historical_count += 1
                self.assertEqual(attrs[path], {"text": "unset", "eol": "unspecified", "binary": "unspecified"})
                self.assertIn(b"\r\n", raw)
                self.assertEqual(package.identity(raw), historical_expected[Path(path).name])
            elif path.endswith((".mp4", ".jpg", ".webp", ".png")):
                binary_count += 1
                self.assertEqual(attrs[path], {"text": "unset", "eol": "unspecified", "binary": "set"})
            else:
                text_count += 1
                self.assertEqual(attrs[path], {"text": "set", "eol": "lf", "binary": "unspecified"})
                self.assertNotIn(b"\r", raw)
                self.assertFalse(raw.startswith(b"\xef\xbb\xbf"))
        self.assertEqual((text_count, binary_count, historical_count), (82, 50, 3))
        non_capsule = subprocess.check_output(
            ["git", "check-attr", "text", "eol", "binary", "--", "docs/portfolio-demo.md", "AGENTS.md"],
            cwd=package.ROOT,
            text=True,
        ).splitlines()
        for line in non_capsule:
            _, _, value = line.rsplit(": ", 2)
            self.assertEqual(value, "unspecified")

    def test_raw_input_eol_drift_is_rejected_without_normalization(self):
        real_raw_file = package.raw_file
        demo_path = "web/src/domain/demo.ts"
        hist_path = "showcase/inputs/historical/preview-verification.json"

        def crlf_demo(root, name):
            data = real_raw_file(root, name)
            return data.replace(b"\n", b"\r\n") if name == demo_path else data

        with patch.object(package, "raw_file", side_effect=crlf_demo):
            with self.assertRaisesRegex(ValueError, "Current producer input capsule differs"):
                package.verify(self.fixture, check_producer_inputs=True)

        def lf_historical(root, name):
            data = real_raw_file(root, name)
            return data.replace(b"\r\n", b"\n") if name == hist_path else data

        with patch.object(package, "raw_file", side_effect=lf_historical):
            with self.assertRaisesRegex(ValueError, "Historical input changed"):
                package.build_payloads(package.ROOT)

        manifest = self.manifest()
        lf_hist_bytes = real_raw_file(package.ROOT, hist_path).replace(b"\r\n", b"\n")
        for row in manifest["packageSource"]["sourceInputs"]:
            if row["path"] == hist_path:
                row.update(package.identity(lf_hist_bytes))
        digest = hashlib.sha256(
            "".join(f"{r['path']}:{r['sha256']}\n" for r in manifest["packageSource"]["sourceInputs"]).encode()
        ).hexdigest()
        manifest["packageSource"]["changesSha256"] = digest
        evidence_path = self.fixture / "evidence/verification.json"
        evidence = json.loads(evidence_path.read_bytes())
        evidence["testedSource"]["changesSha256"] = digest
        evidence_path.write_bytes(package.json_bytes(evidence))
        self.write_manifest(manifest)
        self.rehash("evidence/verification.json")
        with self.assertRaisesRegex(ValueError, "Historical input identity mismatch"):
            package.verify(self.fixture)


if __name__ == "__main__":
    unittest.main()
