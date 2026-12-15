"""Build circe-by-meherun-mehnaj-<version>.vsix without Node.  Usage: python package.py"""
import json
import re
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape, quoteattr

root = Path(__file__).resolve().parent
pkg = json.loads((root / "package.json").read_text(encoding="utf-8"))
out = root / f"{pkg['displayName'].lower().replace(' ', '-')}-{pkg['version']}.vsix"

files = [root / n for n in ("package.json", "extension.js", "README.md", "LICENSE", "icon.png")]
files += [p for d in ("lib", "media") for p in sorted((root / d).rglob("*")) if p.is_file()]

manifest = f"""<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
  <Metadata>
    <Identity Language="en-US" Id={quoteattr(pkg['name'])} Version={quoteattr(pkg['version'])} Publisher={quoteattr(pkg['publisher'])}/>
    <DisplayName>{escape(pkg['displayName'])}</DisplayName>
    <Description xml:space="preserve">{escape(pkg['description'])}</Description>
    <Tags>{escape(','.join(pkg['keywords']))}</Tags>
    <Categories>{escape(','.join(pkg['categories']))}</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Services.Links.Source" Value={quoteattr(pkg['repository']['url'])}/>
      <Property Id="Microsoft.VisualStudio.Services.Links.Support" Value={quoteattr(pkg['bugs']['url'])}/>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value={quoteattr(pkg['engines']['vscode'])}/>
    </Properties>
    <License>extension/LICENSE</License>
    <Icon>extension/icon.png</Icon>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation>
  <Dependencies/>
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/icon.png" Addressable="true"/>
  </Assets>
</PackageManifest>"""

# Every extension needs a content type; files without one (LICENSE) are listed by name.
exts = sorted({p.suffix[1:].lower() for p in files if p.suffix} | {"vsixmanifest"})
types = "".join(f'<Default Extension="{e}" ContentType="application/octet-stream"/>' for e in exts)
types += "".join(
    f'<Override PartName="/extension/{p.relative_to(root).as_posix()}" ContentType="text/plain"/>' for p in files if not p.suffix
)
content_types = f'<?xml version="1.0" encoding="utf-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">{types}</Types>'

# An extension's page can only show pictures by full address. With a GitHub "repository" in
# package.json they are taken from there; without one they are left out.
readme = (root / "README.md").read_text(encoding="utf-8")
repo = re.search(r"github\.com/([^/]+/[^/]+?)(?:\.git)?$", pkg.get("repository", {}).get("url", ""))
picture = r"!\[([^\]]*)\]\((docs/[^)]*)\)"
if repo:
    readme = re.sub(picture, rf"![\1](https://raw.githubusercontent.com/{repo[1]}/HEAD/\2)", readme)
else:
    readme = re.sub(picture + r"\n\n?", "", readme)

with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("[Content_Types].xml", content_types)
    z.writestr("extension.vsixmanifest", manifest)
    for p in files:
        if p == root / "README.md":
            z.writestr("extension/README.md", readme)
        else:
            z.write(p, f"extension/{p.relative_to(root).as_posix()}")

print(f"{out}  ({out.stat().st_size / 1e6:.1f} MB)")
