import { zipSync, strToU8 } from "fflate";
import { mkdir, readFile, writeFile } from "node:fs/promises";
const pkg = await readFile("integrations/vscode/package.json", "utf8");
const { name, version, publisher, description, displayName, engines } = JSON.parse(pkg);
const manifest =
  '<?xml version="1.0" encoding="utf-8"?><PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011"><Metadata><Identity Language="en-US" Id="' +
  name +
  '" Version="' +
  version +
  '" Publisher="' +
  publisher +
  '"/><DisplayName>' +
  displayName +
  '</DisplayName><Description xml:space="preserve">' +
  description +
  '</Description><Categories>Visualization</Categories><Properties><Property Id="Microsoft.VisualStudio.Code.Engine" Value="' +
  engines.vscode +
  '"/><Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="workspace"/></Properties></Metadata><Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation><Dependencies/><Assets><Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/></Assets></PackageManifest>';
const types =
  '<?xml version="1.0" encoding="utf-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="json" ContentType="application/json"/><Default Extension="cjs" ContentType="application/javascript"/><Default Extension="vsixmanifest" ContentType="text/xml"/><Default Extension="txt" ContentType="text/plain"/></Types>';
const files: Record<string, Uint8Array> = {
  "extension/package.json": strToU8(pkg),
  "extension/extension.cjs": await readFile("dist/extension.cjs"),
  "extension/server.cjs": await readFile("dist/server.cjs"),
  "extension.vsixmanifest": strToU8(manifest),
  "[Content_Types].xml": strToU8(types),
};
for (const [name, path] of Object.entries({
  typescript: "LICENSE.txt",
  zod: "LICENSE",
  fflate: "LICENSE",
}))
  files["extension/" + name + "-license.txt"] = await readFile("node_modules/" + name + "/" + path);
await mkdir("dist", { recursive: true });
await writeFile("dist/repolens.vsix", zipSync(files));
