"""Build circe-<version>.vsix without Node.  Usage: python package.py

The details file has the same fields as in extensions the Marketplace has accepted. VS Code
installs a package with fewer, but the Marketplace refuses the upload.
"""
import json
import mimetypes
import re
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape, quoteattr

root = Path(__file__).resolve().parent
pkg = json.loads((root / "package.json").read_text(encoding="utf-8"))
out = root / f"{pkg['name']}-{pkg['version']}.vsix"
source = pkg["repository"]["url"]
web = source.removesuffix(".git")

# Name in the package -> file.
files = {n: root / n for n in ("package.json", "extension.js", "README.md", "CHANGELOG.md", "icon.png")}
files["LICENSE.txt"] = root / "LICENSE"
files |= {p.relative_to(root).as_posix(): p for d in ("lib", "media") for p in sorted((root / d).rglob("*")) if p.is_file()}

properties = {
    "Code.Engine": pkg["engines"]["vscode"],
    "Code.ExtensionDependencies": "",
    "Code.ExtensionPack": "",
    "Code.ExtensionKind": "workspace",
    "Code.LocalizedLanguages": "",
    "Code.EnabledApiProposals": "",
    "Code.ExecutesCode": "true",
    "Services.Links.Source": source,
    "Services.Links.Getstarted": source,
    "Services.Links.GitHub": source,
    "Services.Links.Support": pkg["bugs"]["url"],
    "Services.Links.Learn": pkg["homepage"],
    "Services.Branding.Color": pkg["galleryBanner"]["color"],
    "Services.Branding.Theme": pkg["galleryBanner"]["theme"],
    "Services.GitHubFlavoredMarkdown": "true",
    "Services.Content.Pricing": "Free",
}
assets = {
    "Code.Manifest": "package.json",
    "Services.Content.Details": "README.md",
    "Services.Content.Changelog": "CHANGELOG.md",
    "Services.Content.License": "LICENSE.txt",
    "Services.Icons.Default": "icon.png",
}
property_lines = "\n".join(f'      <Property Id="Microsoft.VisualStudio.{k}" Value={quoteattr(v)} />' for k, v in properties.items())
asset_lines = "\n".join(f'    <Asset Type="Microsoft.VisualStudio.{k}" Path="extension/{v}" Addressable="true" />' for k, v in assets.items())

manifest = f"""<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id={quoteattr(pkg['name'])} Version={quoteattr(pkg['version'])} Publisher={quoteattr(pkg['publisher'])} />
    <DisplayName>{escape(pkg['displayName'])}</DisplayName>
    <Description xml:space="preserve">{escape(pkg['description'])}</Description>
    <Tags>{escape(','.join(pkg['keywords']))}</Tags>
    <Categories>{escape(','.join(pkg['categories']))}</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
{property_lines}
    </Properties>
    <License>extension/LICENSE.txt</License>
    <Icon>extension/icon.png</Icon>
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Code"/>
  </Installation>
  <Dependencies/>
  <Assets>
{asset_lines}
  </Assets>
</PackageManifest>"""

known = {".mjs": "application/javascript", ".js": "application/javascript", ".json": "application/json", ".md": "text/markdown",
         ".woff2": "font/woff2", ".vsixmanifest": "text/xml"}
types = ""
for e in sorted({Path(n).suffix.lower() for n in files if Path(n).suffix} | {".vsixmanifest"}):
    kind = known.get(e) or mimetypes.guess_type("x" + e)[0] or "application/octet-stream"
    types += f'<Default Extension="{e}" ContentType="{kind}"/>'
content_types = f'<?xml version="1.0" encoding="utf-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">{types}</Types>\n'

# On the extension's page, pictures and links only work with their full address.
readme = (root / "README.md").read_text(encoding="utf-8")
raw = web.replace("github.com", "raw.githubusercontent.com")
readme = re.sub(r"!\[([^\]]*)\]\((docs/[^)]*)\)", rf"![\1]({raw}/HEAD/\2)", readme)
readme = readme.replace("](LICENSE)", f"]({web}/blob/HEAD/LICENSE)")

with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("extension.vsixmanifest", manifest)
    z.writestr("[Content_Types].xml", content_types)
    for name, path in files.items():
        if name == "README.md":
            z.writestr("extension/README.md", readme)
        else:
            z.write(path, f"extension/{name}")

print(f"{out}  ({out.stat().st_size / 1e6:.1f} MB)")
