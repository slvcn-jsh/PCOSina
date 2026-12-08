"""Regression for the individually reviewed 3209c5b boundary-before-backup fix."""
from pathlib import Path
import os
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import prepare_portfolio_hosting as hosting


class HostingBoundaryTests(unittest.TestCase):
    def test_boundary_validation_precedes_backup_without_requiring_link_privileges(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            web = root / "web"
            (web / "dist").mkdir(parents=True)
            (web / "dist/index.html").write_bytes(b"new build")
            (web / "vercel.json").write_bytes(b'{"headers":[]}')
            (web / ".vercel/output").mkdir(parents=True)
            (web / ".vercel/output/keep").write_bytes(b"keep")
            real = Path.is_symlink
            def detected_link(path):
                return path == web / ".vercel/output" or real(path)
            with patch.object(hosting, "__file__", str(root / "scripts/prepare_portfolio_hosting.py")), patch.object(Path, "is_symlink", detected_link):
                with self.assertRaisesRegex(SystemExit, "link"):
                    hosting.main()
            self.assertFalse(list((web / ".vercel").glob("output-previous-*")))
            self.assertEqual((web / ".vercel/output/keep").read_bytes(), b"keep")

    @unittest.skipUnless(os.name == "nt", "Windows junction")
    def test_actual_root_and_nested_junctions_refused_before_backup(self):
        for nested in (False, True):
            with self.subTest(nested=nested), tempfile.TemporaryDirectory() as temporary:
                root = Path(temporary)
                web = root / "web"
                (web / "dist").mkdir(parents=True)
                (web / "dist/index.html").write_bytes(b"new build")
                (web / "vercel.json").write_bytes(b'{"headers":[]}')
                (web / ".vercel").mkdir()
                outside = root / "sentinel"
                outside.mkdir()
                (outside / "keep").write_bytes(b"keep")
                output = web / ".vercel/output"
                link = output
                if nested:
                    output.mkdir()
                    link = output / "junction"
                result = subprocess.run(["cmd", "/c", "mklink", "/J", str(link), str(outside)], capture_output=True)
                if result.returncode:
                    self.skipTest("Junction creation unavailable")
                try:
                    with patch.object(hosting, "__file__", str(root / "scripts/prepare_portfolio_hosting.py")):
                        with self.assertRaisesRegex(SystemExit, "link"):
                            hosting.main()
                    self.assertFalse(list((web / ".vercel").glob("output-previous-*")))
                    self.assertEqual((outside / "keep").read_bytes(), b"keep")
                finally:
                    os.rmdir(link)

    def test_root_and_nested_links_are_rejected_before_backup_with_sentinel_preserved(self):
        for nested in (False, True):
            with self.subTest(nested=nested), tempfile.TemporaryDirectory() as temporary:
                root = Path(temporary)
                web = root / "web"
                (web / "dist").mkdir(parents=True)
                (web / "dist/index.html").write_text("new build", encoding="utf-8")
                (web / "vercel.json").write_text('{"headers":[]}', encoding="utf-8")
                (web / ".vercel").mkdir()
                outside = root / "sentinel"
                outside.mkdir()
                (outside / "keep.txt").write_bytes(b"unchanged")
                output = web / ".vercel/output"
                link = output
                if nested:
                    output.mkdir()
                    link = output / "linked"
                try:
                    link.symlink_to(outside, target_is_directory=True)
                except OSError as error:
                    self.skipTest(f"Directory symlinks unavailable: {error.winerror if hasattr(error, 'winerror') else error.errno}")
                with patch.object(hosting, "__file__", str(root / "scripts/prepare_portfolio_hosting.py")):
                    with self.assertRaisesRegex(SystemExit, "link"):
                        hosting.main()
                self.assertEqual((outside / "keep.txt").read_bytes(), b"unchanged")
                self.assertFalse(list((web / ".vercel").glob("output-previous-*")))


if __name__ == "__main__":
    unittest.main()
