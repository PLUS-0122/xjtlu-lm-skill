"""Build a standalone xjtlu-lm skill from its public source files."""

import json
import tempfile
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


ROOT = Path(__file__).resolve().parents[1]
PUBLIC_FILES = (
    ".gitignore", "LICENSE", "README.md", "SKILL.md", "run.mjs",
    "package.json", "package-lock.json", "scripts/pack_skill.py",
    "bin/lm.js", "bin/lm-agent.mjs", "src/agent/browser.js",
    "src/core/attachments.js", "src/core/config.js", "src/core/errors.js",
    "src/core/form-login.js", "src/core/host.js", "src/core/http-session.js",
    "src/core/moodle-reader.cjs", "src/core/paths.js", "src/core/ui.js",
    "src/windows/Window.cs", "src/windows/offscreen.js", "src/windows/query.js",
    "src/windows/session-host.mjs", "src/windows/worker.js",
    "test/agent.mjs", "test/assignment-download.mjs", "test/http-session.mjs",
    "test/windows-background.mjs",
)


def main():
    version = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
    destination = ROOT / "dist" / f"xjtlu-lm-{version}.zip"
    destination.parent.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=destination.parent) as scratch:
        draft = Path(scratch) / "skill.zip"
        with ZipFile(draft, "w") as archive:
            for name in sorted(PUBLIC_FILES):
                entry = ZipInfo(f"xjtlu-lm/{name}")
                entry.create_system = 3
                entry.external_attr = (0o100755 if name.startswith("bin/") else 0o100644) << 16
                archive.writestr(entry, (ROOT / name).read_bytes(), compress_type=ZIP_DEFLATED)
        draft.replace(destination)
    print(destination)


if __name__ == "__main__":
    main()
