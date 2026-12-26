"""Build an unpackable Chrome extension from the manifest's local dependencies."""
import json
import re
from html.parser import HTMLParser
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]


class PageAssets(HTMLParser):
    def __init__(self):
        super().__init__()
        self.files = set()

    def handle_starttag(self, tag, attrs):
        attr = dict(attrs)
        if tag == "script" and "src" in attr:
            self.files.add(attr["src"])
        if tag == "link" and attr.get("rel") == "stylesheet":
            self.files.add(attr["href"])


def build():
    manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    version = manifest["version"]
    if not re.fullmatch(r"[0-9]+(?:\.[0-9]+){0,3}", version):
        raise ValueError("Invalid extension version")
    worker = manifest["background"]["service_worker"]
    pages = [manifest["action"]["default_popup"], manifest["options_page"]]
    files = {"manifest.json", "LICENSE", "PRIVACY.md", "README.md", "CHANGELOG.md", worker, *pages}
    files.update(manifest["icons"].values())
    files.update(manifest["action"]["default_icon"].values())
    for entry in manifest["content_scripts"]:
        files.update(entry.get("js", []))
        files.update(entry.get("css", []))
    assets = PageAssets()
    for page in pages:
        assets.feed((ROOT / page).read_text(encoding="utf-8"))
    assets.close()
    files.update(assets.files)
    source = (ROOT / worker).read_text(encoding="utf-8")
    for imports in re.findall(r"\bimportScripts\(([^)]+)\)", source):
        files.update(re.findall(r"""['"]([^'"]+)['"]""", imports))

    for name in files:
        path = ROOT / name
        if not re.fullmatch(r"(?:icons/)?[a-zA-Z0-9_-]+(?:\.[a-z]+)?", name):
            raise ValueError("Unexpected file name: " + name)
        if not path.is_file() or path.resolve() != path:
            raise ValueError("Invalid extension file: " + name)

    output = ROOT / "dist" / ("simple-translation-plugins-" + version + ".zip")
    output.parent.mkdir(exist_ok=True)
    with ZipFile(str(output), "w", ZIP_DEFLATED) as archive:
        for name in sorted(files):
            archive.write(str(ROOT / name), name)
    with ZipFile(str(output)) as archive:
        if set(archive.namelist()) != files or archive.testzip() is not None:
            raise ValueError("Invalid archive")
    print("{} ({} files)".format(output, len(files)))


if __name__ == "__main__":
    build()
