"""PCOSina transport v1: fixed roles, raw-byte validation, staged deterministic export.

Follows the accepted Barion/FreshKeep/FocusLoop producer contracts. This is a
static evidence/media package, never a substitute for the hosted companion.
Only Python's standard library is required. No clock or network is consulted.
"""
import argparse
import hashlib
import html
import json
import math
from pathlib import Path
import re
import stat
import subprocess
import tempfile
import textwrap

ROOT = Path(__file__).resolve().parents[1]
BASELINE = "16750e8ecb2d965b98ae64ae5a8f7e5eb652ad45"
HISTORICAL = "3209c5be657b8e3b161fbb25f4eb18a18dd0e912"
SPECS = tuple(sorted((
    ("avp", "media/pcosina-avp.mp4", "/demos/pcosina/media/pcosina-avp.mp4", "binary"),
    ("poster", "media/poster.jpg", "/demos/pcosina/media/poster.jpg", "binary"),
    ("captions", "media/walkthrough.vtt", "/demos/pcosina/media/walkthrough.vtt", "utf8-lf"),
    ("stylesheet", "media/overview.css", "/demos/pcosina/media/overview.css", "utf8-lf"),
    ("transcript", "transcript.html", "/demos/pcosina/transcript.html", "utf8-lf"),
    ("metadata", "media/metadata.json", "/demos/pcosina/media/metadata.json", "utf8-lf"),
    ("screenshot-plan", "captures/pcosina-plan.webp", "/images/pcosina-plan.webp", "binary"),
    ("screenshot-grocery", "captures/pcosina-grocery.webp", "/images/pcosina-grocery.webp", "binary"),
    ("verification", "evidence/verification.json", "/evidence/pcosina-preview-verification.json", "utf8-lf"),
), key=lambda row: row[1]))
PRESERVED = {
    "media/pcosina-avp.mp4": (22880746, "91628c96aa34ac711e623d28ca70a8a0b534d2dd001b71e61999bd313f2683e3"),
    "media/poster.jpg": (170708, "481d96b59aef83587b94ae8116d9ec08ab35ad0d2d96ec7450754caf1b6ea86a"),
    "captures/pcosina-plan.webp": (105886, "f8dfbf9e46981930b3b332b1b5c36b9288ff5c9a12fccd57400fe14434d33ae4"),
    "captures/pcosina-grocery.webp": (107414, "0f0f2ec8c5c5abe7c3f9db77d717dd1d649e239f1694a3ac7ff3eedd1c1575fd"),
}
GATES = {
    "P5-L01": "DEFERRED / DOCUMENTED LIMITATION / PRESERVED",
    "FocusLoop-WebKit-transcript": "DOCUMENTED LIMITATION / PRESERVED: Windows WebKit link Tab traversal unverified; programmatic focus/Enter is separate evidence",
    "P7-LINUX": "OPEN / UNVERIFIED / RELEASE-BLOCKING",
    "P7-LINK": "OPEN / UNVERIFIED / RELEASE-BLOCKING",
}
README = """# PCOSina canonical producer package — transport v1

Nine public payloads plus manifest.json and this maintainer-only README.
Never publish these two controls, sourceInputs, authoring inputs or app workers.
Validate: python -B scripts/pcosina_showcase.py verify <package-directory>
Export: python -B scripts/pcosina_showcase.py export <new-output-directory>
Existing output is refused. Export stages and validates before publication.
All nine mappings are verbatim, transform=none. No HTML mount or EOL normalization.
Raw UTF-8 LF without BOM; hashes are computed on actual stored bytes.
changesSha256 hashes sorted <repo-relative-path>:<raw-sha256>\\n UTF-8 lines.
The reviewed modified snapshot is baseline plus the declared source-input set.
The genuine hosted browser companion/backend are separate integration dependencies.
Never copy the application service worker or root-relative web/dist into the portfolio.
Media/captures are historical; source/capture revisions remain unknown.
Narration text was locally transcribed and checked against embedded captions.
Independent listening, sound audit, rights clearance and individual role confirmation
remain limitations. This package is not a public-release or full accessibility certificate.
No deployed revision, Android device run or hosted Firebase planning is certified.
Preserve P5-L01 and the FocusLoop WebKit transcript limitation.
P7-LINUX and P7-LINK remain OPEN / UNVERIFIED / RELEASE-BLOCKING.
"""
CSS = """html{color-scheme:light}body{margin:0;background:#fffaf7;color:#29201f;font:1.1rem/1.65 system-ui,sans-serif}main{max-width:48rem;margin:auto;padding:2rem 1rem}a{color:#76223d}a:focus-visible{outline:3px solid #76223d;outline-offset:4px}h1,h2{line-height:1.25}.time{font-variant-numeric:tabular-nums;font-weight:600}li{margin-block:1rem}footer{border-top:1px solid #76223d;margin-top:2rem;padding-top:1rem}@media print{body{background:white}a{color:inherit}}
"""


def require(condition, message):
    if not condition:
        raise ValueError(message)


def json_bytes(value):
    return (json.dumps(value, ensure_ascii=False, indent=2, sort_keys=True, allow_nan=False) + "\n").encode("utf-8")


def identity(content):
    return {"bytes": len(content), "sha256": hashlib.sha256(content).hexdigest()}


def relative(value):
    require(isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9._-]+(?:/[A-Za-z0-9._-]+)*", value), "Unsafe relative path")
    for part in value.split("/"):
        require(part not in (".", "..") and not part.endswith("."), "Unsafe path segment")
        require(not re.fullmatch(r"con|prn|aux|nul|com[1-9]|lpt[1-9]", part.split(".")[0], re.I), "Reserved path")
    return value


def no_links(path):
    """Reject symlinks AND Windows junction/reparse points in every ancestor."""
    path = path.absolute()
    for item in [*reversed(path.parents), path]:
        try:
            info = item.lstat()
        except FileNotFoundError:
            continue
        require(not stat.S_ISLNK(info.st_mode) and not (getattr(info, "st_file_attributes", 0) & 0x400), f"Link/reparse point refused: {item.name}")
    return path.resolve(strict=False)


def raw_file(root, name):
    candidate = no_links(root / relative(name))
    require(candidate.is_file(), f"Missing regular file: {name}")
    require(candidate.resolve().is_relative_to(root.resolve()), "Source escapes root")
    return candidate.read_bytes()


def decode_lf(content):
    text = content.decode("utf-8", errors="strict")
    require(not text.startswith("\ufeff") and "\r" not in text and text.endswith("\n"), "Expected raw UTF-8 LF without BOM")
    return text


def public_text(text):
    require(not re.search(r"(?<![A-Za-z])[A-Za-z]:[\\/]|/Users/|/home/|-----BEGIN .*PRIVATE KEY|AIza[0-9A-Za-z_-]{20,}|Bearer\s+\S+|https?://[^\s/]+:[^\s@]+@", text, re.I), "Private/machine/credential text refused")


def parse_json(content):
    def unique(pairs):
        obj = {}
        for key, value in pairs:
            require(key not in obj, f"Duplicate JSON key: {key}")
            obj[key] = value
        return obj
    value = json.loads(decode_lf(content), object_pairs_hook=unique,
                       parse_constant=lambda _: require(False, "Nonfinite JSON"))
    require(json_bytes(value) == content, "Expected canonical JSON serialization")
    return value


def timestamp(seconds):
    ms = round(seconds * 1000)
    return f"{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d}.{ms % 1000:03d}"


def narration_cues(narration):
    require(narration["schemaVersion"] == 1 and narration["language"] == "en", "Narration schema/language")
    require(narration["mediaSha256"] == PRESERVED["media/pcosina-avp.mp4"][1] and narration["durationSeconds"] == 160, "Narration media reference")
    result = []
    previous = 0
    for cue in narration["cues"]:
        a, b, text = cue["start"], cue["end"], cue["text"]
        require(type(a) in (float, int) and type(b) in (float, int) and math.isfinite(a) and math.isfinite(b) and previous <= a < b <= 160, "Invalid/overlapping caption timing")
        require(isinstance(text, str) and text.strip() == text and text and not re.search(r"[<>\r\n]", text), "Invalid narration text")
        # Split long utterances into at most two 42-character lines per cue.
        words = text.split()
        chunks, chunk = [], []
        for word in words:
            if chunk and len(" ".join([*chunk, word])) > 78:
                chunks.append(" ".join(chunk)); chunk = []
            chunk.append(word)
        chunks.append(" ".join(chunk))
        offset = 0
        for part in chunks:
            start = a + (b - a) * offset / len(text)
            offset += len(part) + 1
            end = min(b, a + (b - a) * offset / len(text))
            result.append({"start": round(start, 3), "end": round(end, 3), "text": part})
        previous = b
    require(len(result) >= 40 and result[-1]["end"] >= 150, "Incomplete narration")
    return result


def captions_for(narration):
    blocks = ["WEBVTT", "NOTE English narration. Historical edited AVP; see transcript for review limits."]
    for index, cue in enumerate(narration_cues(narration), 1):
        lines = textwrap.wrap(cue["text"], width=42, break_long_words=False, break_on_hyphens=False)
        require(len(lines) <= 2, "Caption exceeds two lines")
        blocks.append(f"{index}\n{timestamp(cue['start'])} --> {timestamp(cue['end'])}\n" + "\n".join(lines))
    return ("\n\n".join(blocks) + "\n").encode()


def transcript_for(narration):
    paragraphs = "\n".join(f'<li><span class="time">{timestamp(c["start"])[:-4]}</span> <span>{html.escape(c["text"])}</span></li>' for c in narration["cues"])
    return ('''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>PCOSina project AVP — narration transcript</title><link rel="icon" href="data:,"><link rel="stylesheet" href="media/overview.css"></head>
<body><main><p><a href="/projects/pcosina#product">Back to PCOSina</a></p>
<h1>PCOSina project AVP: narration transcript</h1>
<p>Retained 160-second edited project presentation. The following text reproduces the narration; it is separate from today's browser companion and native Android verification.</p>
<section aria-labelledby="review"><h2 id="review">About this transcript</h2>
<p>Locally transcribed from the film's audio and checked against its embedded captions. Names and a false recognition near 139 seconds were corrected. Independent human listening and an exhaustive non-speech sound audit remain pending. Timing uses speech alignment rather than original author cue data. This is a narration transcript, not audio description or a full accessibility certification.</p>
<p>The footage combines kitchen scenes, graphics and historical app screens. Precise capture/build identities and redistribution rights for every component are not independently established. The closing visual credit reads “Developed by Quadrant”.</p></section>
<section aria-labelledby="narration"><h2 id="narration">Narration</h2><ol>
''' + paragraphs + '''
</ol></section><footer><p><a href="media/pcosina-avp.mp4">Open the project film</a> · <a href="media/walkthrough.vtt">English WebVTT captions</a></p>
<p>PCOSina is wellness decision support, not a diagnosis engine or medical device. Optional ML cannot override hard constraints. Nutrition and grocery prices are estimates.</p>
<p>PCOSina research: Team Quadrant — Larraine Carmelite R. Geronimo, Janelle P. Facto, Hanna P. Libut and Joshua E. Salvacion. Individual engineering responsibilities are not assigned by this transcript. Recognition remains pending approved evidence.</p></footer></main></body></html>
''').encode()


def metadata_for(narration, producer_baseline=BASELINE):
    return {
        "schemaVersion": 1, "projectSlug": "pcosina", "sourcePublic": True,
        "source": {"repository": "https://github.com/slvcn-jsh/PCOSina", "publicBaselineRevision": producer_baseline, "visibilityVerifiedOn": "2026-12-08", "currentUncommittedInputsPublished": False, "note": "Public source links identify the source baseline, not external unreviewed local files."},
        "product": {"name": "PCOSina", "kind": "offline-first Filipino-PCOS wellness meal planning", "medicalDevice": False},
        "revisions": {"producerBaseline": producer_baseline, "historicalHostingCorrection": HISTORICAL, "mediaRevision": None, "captureRevision": None, "observedDeployedRevision": None, "observedDeployedAt": None},
        "avp": {"status": "approved-retained", "src": "/demos/pcosina/media/pcosina-avp.mp4", "poster": "/demos/pcosina/media/poster.jpg", "durationSeconds": 160, "width": 1920, "height": 1080, "kind": "historical-edited-project-presentation", "captions": {"vttSrc": "/demos/pcosina/media/walkthrough.vtt", "transcriptHref": "/demos/pcosina/transcript.html", "mode": "webvtt-and-burned-in", "isVerbatimTranscript": True, "scope": "narration; independent listening and sound audit pending"}},
        "demo": {"kind": "separately-hosted-genuine-browser-companion", "simulation": False, "query": "?demo=1&embed=1", "previewUrl": None, "configurationVariable": "PCOSINA_PREVIEW_URL", "unconfiguredFallback": "Companion unavailable; explore the saved media and historical captures.", "acceptanceScope": "saved-plan exploration and local automated behavior; hosted live planning unverified", "persistence": "visitor-local IndexedDB and prefixed localStorage", "resetSupported": True, "resetNote": "Clears demo browser state; does not delete Firebase anonymous accounts or backend request/job records.", "nativeParityVerified": False, "liveRequirements": ["Available backend and current response schema", "Firebase anonymous authentication", "reCAPTCHA Enterprise App Check", "Exact authorized origins/domains and separate-origin hosting"], "limits": ["Browser is separate from Kotlin/Compose and native persistence.", "Background reminders and support-message delivery are unavailable in the browser.", "A health response does not prove authenticated generation or swaps.", "Starting week is historical captured solver output; capture-time planner/catalog/profile lineage is incomplete.", "Dates/IDs are rebased for display; no fictional meal history is seeded."]},
        "planning": {"contract": "deterministic preference-aware filtering followed by deterministic optimization", "implementation": "OR-Tools CP-SAT in current backend; preserve separately from research MILP terminology", "ml": "optional assistive ranking; cannot override hard constraints"},
        "ownership": {"researchTeam": "Quadrant", "researchAuthors": ["Larraine Carmelite R. Geronimo", "Janelle P. Facto", "Hanna P. Libut", "Joshua E. Salvacion"], "projectCredit": "Developed by Quadrant (retained film closing credit)", "individual": "Joshua E. Salvacion is a research coauthor; exact individual software responsibilities await owner confirmation.", "soleDeveloperClaim": False, "recognition": "pending approved evidence; no public award claim"},
        "provenance": {"film": {"origin": "owner-supplied master; retained portfolio derivative", "masterFilename": "PCOSINA_AVP_FINAL_MASTER_4K_CAPTIONED.mp4", "masterSha256": "e2d3bd79e440bccd379307e24c5da89d70ca5017c30a63249d8c42c3b5068b35", "preparedOn": "2026-12-06", "capturedAt": None, "sourceRevision": None, "regenerated": False, "audioPacketSha256Historical": "9f585b3231b4326d07233793d679b2535f87a0ab73fbaab61accb05486bb6c12"}, "poster": {"sourceTimeSeconds": 64, "regenerated": False}, "captures": {"origin": "retained portfolio representative WebP captures", "dimensions": [784, 1745], "originalNames": ["tools/avp/v2_3d/public/assets/week.png", "tools/avp/v2_3d/public/assets/shopping.png"], "originalsRecovered": False, "captureMethod": None, "captureTime": None, "device": None, "buildRevision": None, "privacyReview": "retained historical representative app screens, not new visitor captures; no current-state/native parity claim"}, "rights": "Owner supplied/approved film retained; independent component-level voice/music/footage/screenshot redistribution clearance is not established."},
        "accessibility": {"narration": narration, "independentListeningReviewed": False, "fullSoundAuditCompleted": False},
        "gates": GATES,
    }


def input_paths(root):
    # Whole tracked web client/config/assets plus affected backend authority. Never .env.local or secrets.
    tracked = subprocess.check_output(["git", "ls-tree", "-r", "--name-only", BASELINE, "web", "backend/domain", "backend/services"], cwd=root, text=True).splitlines()
    explicit = [".gitattributes", "scripts/pcosina_showcase.py", "scripts/test_pcosina_showcase.py", "scripts/test_prepare_portfolio_hosting.py", "scripts/prepare_portfolio_hosting.py", "backend/main.py", "backend/tests/test_app_check_enforcement.py", "backend/tests/test_portfolio_swap.py", "backend/tests/test_meal_planner.py", "backend/tests/test_planner_response_contract.py", "backend/tests/test_no_safe_plan_contract.py", "app/build.gradle.kts", "design-system/screen-parity.json"]
    authored = [p.relative_to(root).as_posix() for p in (root / "showcase/inputs").rglob("*") if p.is_file()]
    # The new focused toolbar test is untracked until a separately authorized commit.
    explicit.append("web/src/portfolio-disclosures.test.tsx")
    return sorted(set(tracked + explicit + authored))


def source_for(root):
    head = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=root, text=True).strip()
    if head != BASELINE:
        subprocess.check_call(["git", "merge-base", "--is-ancestor", BASELINE, head], cwd=root, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    rows = [{"path": name, **identity(raw_file(root, name))} for name in input_paths(root)]
    digest = hashlib.sha256("".join(f"{r['path']}:{r['sha256']}\n" for r in rows).encode()).hexdigest()
    dirty = bool(subprocess.check_output(["git", "status", "--porcelain", "--untracked-files=all"], cwd=root, text=True).strip())
    return {"baselineRevision": head, "workingTree": "modified" if dirty else "clean", "publishedSourceCommitVerified": False, "sourceInputs": rows, "changesSha256": digest}


def build_payloads(root):
    source = source_for(root)
    narration = json.loads(raw_file(root, "showcase/inputs/narration.json"))
    metadata = metadata_for(narration, producer_baseline=source["baselineRevision"])
    verification = json.loads(raw_file(root, "showcase/inputs/verification.json"))
    for name, expected in verification["historical"]["retainedInputs"].items():
        require(identity(raw_file(root, f"showcase/inputs/historical/{name}")) == expected, f"Historical input changed: {name}")
    verification["testedSource"] = {"baselineRevision": source["baselineRevision"], "workingTree": source["workingTree"], "changesSha256": source["changesSha256"], "note": "Exact declared input capsule; not certification of a clean commit, historical film or hosted/native runtime."}
    payloads = {name: raw_file(root, "showcase/inputs/" + name) for name in PRESERVED}
    payloads.update({"media/walkthrough.vtt": captions_for(narration), "media/overview.css": CSS.encode(), "transcript.html": transcript_for(narration), "media/metadata.json": json_bytes(metadata), "evidence/verification.json": json_bytes(verification)})
    manifest = {"schemaVersion": 1, "projectSlug": "pcosina", "sourcePublic": True, "packageSource": source, "metadata": {"sourcePath": "media/metadata.json", **identity(payloads["media/metadata.json"])}, "files": [{"role": role, "sourcePath": name, "portfolioPath": url, "encoding": encoding, "transform": "none", **identity(payloads[name])} for role, name, url, encoding in SPECS], "gates": GATES}
    return {**payloads, "manifest.json": json_bytes(manifest), "README.md": README.encode()}


def verify(package, check_producer_inputs=False):
    package = no_links(Path(package))
    require(package.is_dir(), "Package directory missing")
    expected = {"manifest.json", "README.md", *(row[1] for row in SPECS)}
    directories = {str(Path(p).parent).replace("\\", "/") for p in expected} - {"."}
    actual = set()
    for item in package.rglob("*"):
        no_links(item)
        name = item.relative_to(package).as_posix()
        if item.is_dir():
            require(name in directories, f"Unexpected directory: {name}")
        else:
            require(item.is_file(), "Nonregular package entry")
            actual.add(name)
    require(actual == expected, "Package file allowlist mismatch")
    contents = {name: raw_file(package, name) for name in expected}
    manifest = parse_json(contents["manifest.json"])
    require(set(manifest) == {"schemaVersion", "projectSlug", "sourcePublic", "packageSource", "metadata", "files", "gates"}, "Manifest schema fields")
    require(type(manifest["schemaVersion"]) is int and manifest["schemaVersion"] == 1 and manifest["projectSlug"] == "pcosina" and manifest["sourcePublic"] is True, "Manifest identity/version")
    require(manifest["gates"] == GATES and contents["README.md"] == README.encode(), "Control/gate mismatch")
    rows = manifest["files"]
    require(len(rows) == len(SPECS), "Payload count")
    for row, (role, name, url, encoding) in zip(rows, SPECS):
        require(row == {"role": role, "sourcePath": name, "portfolioPath": url, "encoding": encoding, "transform": "none", **identity(contents[name])}, f"Role/path/raw-byte identity mismatch: {role}")
        if encoding == "utf8-lf":
            public_text(decode_lf(contents[name]))
    for name, (size, digest) in PRESERVED.items():
        require(identity(contents[name]) == {"bytes": size, "sha256": digest}, f"Approved media changed: {name}")
    source = manifest["packageSource"]
    require(set(source) == {"baselineRevision", "workingTree", "publishedSourceCommitVerified", "sourceInputs", "changesSha256"}, "Source schema")
    require(isinstance(source["baselineRevision"], str) and bool(re.fullmatch(r"[0-9a-f]{40}", source["baselineRevision"])), "Source attribution")
    if source["baselineRevision"] != BASELINE:
        is_ancestor = subprocess.run(["git", "merge-base", "--is-ancestor", BASELINE, source["baselineRevision"]], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False).returncode == 0
        require(is_ancestor, "Source attribution")
    require(source["workingTree"] in ("clean", "modified") and source["publishedSourceCommitVerified"] is False, "Source attribution")
    names = []
    for row in source["sourceInputs"]:
        require(set(row) == {"path", "bytes", "sha256"}, "Source-input schema")
        names.append(relative(row["path"]))
        require(type(row["bytes"]) is int and row["bytes"] >= 0 and re.fullmatch(r"[0-9a-f]{64}", row["sha256"]), "Source-input identity")
    require(names and names == sorted(set(names)), "Duplicate/unsorted source inputs")
    digest = hashlib.sha256("".join(f"{r['path']}:{r['sha256']}\n" for r in source["sourceInputs"]).encode()).hexdigest()
    require(source["changesSha256"] == digest, "Source-input digest mismatch")
    metadata = parse_json(contents["media/metadata.json"])
    require(manifest["metadata"] == {"sourcePath": "media/metadata.json", **identity(contents["media/metadata.json"])}, "Metadata reference")
    narration = metadata["accessibility"]["narration"]
    require(metadata == metadata_for(narration, producer_baseline=source["baselineRevision"]), "Metadata/profile contract mismatch")
    require(contents["media/walkthrough.vtt"] == captions_for(narration), "Caption/narration mismatch")
    require(contents["transcript.html"] == transcript_for(narration), "Transcript/narration mismatch")
    require(contents["media/overview.css"] == CSS.encode(), "Stylesheet contract mismatch")
    evidence = parse_json(contents["evidence/verification.json"])
    require(evidence["projectSlug"] == "pcosina" and evidence["schemaVersion"] == 1 and evidence["gates"] == GATES, "Evidence identity/gates")
    require(evidence["testedSource"]["baselineRevision"] == source["baselineRevision"] and evidence["testedSource"]["changesSha256"] == digest and evidence["testedSource"]["workingTree"] == source["workingTree"], "Evidence/source mismatch")
    source_by_path = {row["path"]: {"bytes": row["bytes"], "sha256": row["sha256"]} for row in source["sourceInputs"]}
    for name, expected in evidence["historical"]["retainedInputs"].items():
        require(source_by_path.get(f"showcase/inputs/historical/{name}") == expected, f"Historical input identity mismatch: {name}")
    require(evidence["deployment"]["observedDeployedRevision"] is None and evidence["current"]["hostedLivePlanningVerified"] is False, "Unsupported deployed/live claim")
    # Every runtime link is an explicit portfolio route or a fixed payload.
    targets = {row[1] for row in SPECS}
    for reference in re.findall(r'(?:href|src)="([^"]+)"', contents["transcript.html"].decode()):
        require(reference in ("/projects/pcosina#product", "data:,") or reference in targets, "Unmapped HTML reference")
    for name in ("manifest.json", "README.md"):
        public_text(decode_lf(contents[name]))
    if check_producer_inputs:
        require(source == source_for(ROOT), "Current producer input capsule differs")
        require(contents == build_payloads(ROOT), "Current producer projections differ")
    return {"manifest": identity(contents["manifest.json"]), "payloadCount": len(rows), "sourceInputCount": len(names), "changesSha256": digest}


def export(root, output):
    output = no_links(Path(output))
    require(not output.exists(), "Output already exists; choose a new directory")
    # Output is restricted to this checkout's ignored delivery area, never source/other repos.
    area = no_links(root / "output/phase6")
    require(output.is_relative_to(area) and output != area, "Output must be beneath output/phase6")
    output.parent.mkdir(parents=True, exist_ok=True)
    contents = build_payloads(root)
    with tempfile.TemporaryDirectory(prefix=".pcosina-stage-", dir=output.parent) as temporary:
        stage = Path(temporary) / "package"
        stage.mkdir()
        for name, content in contents.items():
            target = stage / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(content)
        result = verify(stage)
        # rename refuses an existing destination; pre-existing results are never replaced.
        require(not output.exists(), "Output appeared during assembly")
        stage.rename(output)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("export", "verify"))
    parser.add_argument("directory", type=Path)
    parser.add_argument("--check-producer-inputs", action="store_true")
    args = parser.parse_args()
    result = export(ROOT, args.directory.absolute()) if args.command == "export" else verify(args.directory, args.check_producer_inputs)
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
