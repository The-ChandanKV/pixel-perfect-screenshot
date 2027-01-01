import * as vscode from "vscode";
import { analyzeFolder } from "../../scripts/local";
import { htmlReport } from "../../src/engine/publication";

export function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(
    vscode.commands.registerCommand("repolens.analyze", async () => {
      if (!vscode.workspace.isTrusted) {
        void vscode.window.showErrorMessage("Open a trusted folder first.");
        return;
      }
      const folders = vscode.workspace.workspaceFolders;
      const folder =
        folders?.length === 1 ? folders[0] : await vscode.window.showWorkspaceFolderPick();
      if (!folder || folder.uri.scheme !== "file") {
        void vscode.window.showInformationMessage("Open a local folder in VS Code.");
        return;
      }
      try {
        const a = await vscode.window.withProgress(
          { location: vscode.ProgressLocation.Notification, title: "RepoLens · " + folder.name },
          () => analyzeFolder(folder.uri.fsPath),
        );
        const panel = vscode.window.createWebviewPanel(
          "repolens.report",
          "RepoLens · " + a.name,
          vscode.ViewColumn.Beside,
          { enableScripts: false, localResourceRoots: [] },
        );
        panel.webview.html = htmlReport(a);
      } catch (error) {
        vscode.window.showErrorMessage(error instanceof Error ? error.message : "Analysis failed.");
      }
    }),
  );
}
