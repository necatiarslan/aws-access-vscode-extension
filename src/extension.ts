import * as vscode from 'vscode';
import * as ui from './access/UI';
import * as StatusBar from './access/StatusBarItem';
import { ProfileWebview } from './access/ProfileWebview';

export function activate(context: vscode.ExtensionContext) {
	ui.logToOutput('Aws CLI Credentials is now active!');

	const profileWebview = ProfileWebview.Create(context);

	new StatusBar.StatusBarItem(context);

	context.subscriptions.push(vscode.commands.registerCommand(ProfileWebview.OpenCommand, () => {
		profileWebview.Open();
	}));
	
	context.subscriptions.push(vscode.commands.registerCommand('aws-credentials-vscode-extension.RefreshCredentials', () => {
		StatusBar.StatusBarItem.Current.GetCredentials();
	}));

	context.subscriptions.push(vscode.commands.registerCommand('aws-credentials-vscode-extension.SetAwsLoginCommand', () => {
		StatusBar.StatusBarItem.Current.SetAwsLoginCommand();
	}));

	context.subscriptions.push(vscode.commands.registerCommand('aws-credentials-vscode-extension.ListAwsProfiles', () => {
		StatusBar.StatusBarItem.Current.ListAwsProfiles();
	}));

	context.subscriptions.push(vscode.commands.registerCommand('aws-credentials-vscode-extension.RunLoginCommand', () => {
		StatusBar.StatusBarItem.Current.RunLoginCommand();
	}));

	context.subscriptions.push(vscode.commands.registerCommand('aws-credentials-vscode-extension.PauseAutoLogin', () => {
		StatusBar.StatusBarItem.Current.PauseAutoLogin();
	}));

	context.subscriptions.push(vscode.commands.registerCommand('aws-credentials-vscode-extension.SetActiveProfile', () => {
		StatusBar.StatusBarItem.Current.SetActiveProfile();
	}));

	context.subscriptions.push(vscode.commands.registerCommand('aws-credentials-vscode-extension.ShowActiveCredentials', () => {
		StatusBar.StatusBarItem.Current.ShowActiveCredentials();
	}));

	context.subscriptions.push(vscode.commands.registerCommand('aws-credentials-vscode-extension.ShowDefaultCredentials', () => {
		StatusBar.StatusBarItem.Current.ShowDefaultCredentials();
	}));

	context.subscriptions.push(vscode.commands.registerCommand('aws-credentials-vscode-extension.OpenCredentialsFile', () => {
		StatusBar.StatusBarItem.Current.OpenCredentialsFile();
	}));

	context.subscriptions.push(vscode.commands.registerCommand('aws-credentials-vscode-extension.OpenConfigFile', () => {
		StatusBar.StatusBarItem.Current.OpenConfigFile();
	}));

	context.subscriptions.push(vscode.commands.registerCommand('aws-credentials-vscode-extension.TestAwsConnectivity', () => {
		StatusBar.StatusBarItem.Current.TestAwsConnectivity();
	}));

	context.subscriptions.push(vscode.commands.registerCommand('aws-credentials-vscode-extension.CopyCredentialsToDefaultProfile', () => {
		StatusBar.StatusBarItem.Current.CopyCredentialsToDefaultProfile();
	}));

	context.subscriptions.push(vscode.window.onDidCloseTerminal((terminal) => {
			StatusBar.StatusBarItem.Current.onDidCloseTerminal(terminal);
	}));

}

export function deactivate() {
	ui.logToOutput('Aws CLI Credentials is now de-active!');
	StatusBar.StatusBarItem.Current?.Dispose();
	ProfileWebview.GetCurrent()?.Dispose();
	ui.dispose();
}
