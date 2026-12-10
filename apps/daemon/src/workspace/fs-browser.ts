import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface DirectoryEntryDto {
  name: string;
  path: string;
  isGitRepo: boolean;
}

export interface BrowseDirectoryResultDto {
  currentPath: string;
  parentPath: string | null;
  isRootList: boolean;
  entries: DirectoryEntryDto[];
  quickPaths: Array<{ label: string; path: string }>;
}

export interface PickFolderResultDto {
  supported: boolean;
  cancelled: boolean;
  path: string | null;
  error?: string;
}

function getQuickPaths(): Array<{ label: string; path: string }> {
  const home = os.homedir();
  const candidates: Array<{ label: string; path: string }> = [
    { label: 'Benutzerordner', path: home },
    { label: 'Desktop', path: path.join(home, 'Desktop') },
    { label: 'Dokumente', path: path.join(home, 'Documents') },
  ];

  if (process.platform === 'win32') {
    for (const devRoot of ['C:\\Entwicklung', 'C:\\Projekte', 'C:\\Projects', 'C:\\Dev', 'D:\\Projekte']) {
      if (fs.existsSync(devRoot)) {
        candidates.push({ label: devRoot, path: devRoot });
      }
    }
  }

  return candidates.filter((c) => {
    try {
      return fs.statSync(c.path).isDirectory();
    } catch {
      return false;
    }
  });
}

function listWindowsDrives(): DirectoryEntryDto[] {
  const drives: DirectoryEntryDto[] = [];
  for (let code = 65; code <= 90; code++) {
    const drive = `${String.fromCharCode(code)}:\\`;
    try {
      if (fs.existsSync(drive)) {
        drives.push({ name: drive, path: drive, isGitRepo: false });
      }
    } catch {
      // Skip inaccessible drive letters (e.g. empty card readers)
    }
  }
  return drives;
}

export function browseDirectory(requestedPath?: string): BrowseDirectoryResultDto {
  const quickPaths = getQuickPaths();

  if (requestedPath === '__DRIVES__' && process.platform === 'win32') {
    return {
      currentPath: 'Computer (Laufwerke)',
      parentPath: null,
      isRootList: true,
      entries: listWindowsDrives(),
      quickPaths,
    };
  }

  let targetPath = requestedPath?.trim() ? path.resolve(requestedPath.trim()) : os.homedir();
  try {
    if (!fs.statSync(targetPath).isDirectory()) {
      targetPath = path.dirname(targetPath);
    }
  } catch {
    targetPath = os.homedir();
  }

  const parsed = path.parse(targetPath);
  let parentPath: string | null = null;
  if (targetPath !== parsed.root) {
    parentPath = path.dirname(targetPath);
  } else if (process.platform === 'win32') {
    parentPath = '__DRIVES__';
  }

  const entries: DirectoryEntryDto[] = [];
  try {
    const dirents = fs.readdirSync(targetPath, { withFileTypes: true });
    for (const dirent of dirents) {
      if (!dirent.isDirectory()) continue;
      // Skip noisy internal/system directories
      if (
        dirent.name === 'node_modules' ||
        dirent.name === '$Recycle.Bin' ||
        dirent.name === 'System Volume Information' ||
        (dirent.name.startsWith('.') && dirent.name !== '.github')
      ) {
        continue;
      }
      const fullPath = path.join(targetPath, dirent.name);
      let isGitRepo = false;
      try {
        isGitRepo = fs.existsSync(path.join(fullPath, '.git'));
      } catch {
        isGitRepo = false;
      }
      entries.push({
        name: dirent.name,
        path: fullPath,
        isGitRepo,
      });
    }
  } catch {
    // Unreadable directory: return empty entries cleanly
  }

  entries.sort((a, b) => {
    if (a.isGitRepo !== b.isGitRepo) return a.isGitRepo ? -1 : 1;
    return a.name.localeCompare(b.name, 'de', { sensitivity: 'base' });
  });

  return {
    currentPath: targetPath,
    parentPath,
    isRootList: false,
    entries,
    quickPaths,
  };
}

/**
 * Modern native Windows Explorer folder picker using COM IFileOpenDialog (FOS_PICKFOLDERS),
 * with automatic fallback to Windows Forms FolderBrowserDialog.
 */
const WINDOWS_PICKER_PS = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'

$code = @"
using System;
using System.Runtime.InteropServices;

public static class ForgeDeskFolderPicker {
    [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")]
    private class FileOpenDialogRCW {}

    [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IFileOpenDialog {
        [PreserveSig] int Show(IntPtr parent);
        void SetFileTypes();
        void SetFileTypeIndex(uint iFileType);
        void GetFileTypeIndex(out uint piFileType);
        void Advise();
        void Unadvise();
        void SetOptions(uint fos);
        void GetOptions(out uint pfos);
        void SetDefaultFolder(IShellItem psi);
        void SetFolder(IShellItem psi);
        void GetFolder(out IShellItem ppsi);
        void GetCurrentSelection(out IShellItem ppsi);
        void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string pszName);
        void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string pszName);
        void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string pszTitle);
        void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string pszText);
        void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string pszLabel);
        void GetResult(out IShellItem ppsi);
    }

    [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IShellItem {
        void BindToHandler();
        void GetParent();
        void GetDisplayName(uint sigdnName, [MarshalAs(UnmanagedType.LPWStr)] out string ppszName);
    }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
    private static extern void SHCreateItemFromParsingName(string pszPath, IntPtr pbc, ref Guid riid, out IShellItem ppv);

    public static string Pick(string title, string initialDir) {
        var dialog = (IFileOpenDialog)new FileOpenDialogRCW();
        uint options;
        dialog.GetOptions(out options);
        // FOS_PICKFOLDERS (0x20) | FOS_FORCEFILESYSTEM (0x40) | FOS_PATHMUSTEXIST (0x800)
        dialog.SetOptions(options | 0x20u | 0x40u | 0x800u);
        if (!string.IsNullOrEmpty(title)) {
            dialog.SetTitle(title);
        }
        if (!string.IsNullOrEmpty(initialDir) && System.IO.Directory.Exists(initialDir)) {
            try {
                Guid shellItemGuid = new Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE");
                IShellItem item;
                SHCreateItemFromParsingName(initialDir, IntPtr.Zero, ref shellItemGuid, out item);
                dialog.SetFolder(item);
            } catch {}
        }
        int hr = dialog.Show(IntPtr.Zero);
        if (hr != 0) return null;
        IShellItem result;
        dialog.GetResult(out result);
        string path;
        result.GetDisplayName(0x80058000u, out path); // SIGDN_FILESYSPATH
        return path;
    }
}
"@

$initialDir = $env:FORGEDESK_PICK_INITIAL
try {
    Add-Type -TypeDefinition $code -Language CSharp
    $selected = [ForgeDeskFolderPicker]::Pick("ForgeDesk - Ordner auswaehlen", $initialDir)
    if ($selected) { Write-Output $selected }
} catch {
    Add-Type -AssemblyName System.Windows.Forms
    $form = New-Object System.Windows.Forms.Form
    $form.TopMost = $true
    $dialog = New-Object System.Windows.Forms.FolderBrowserDialog
    $dialog.Description = "ForgeDesk - Lokalen Projektordner auswaehlen"
    if ($initialDir -and (Test-Path $initialDir)) { $dialog.SelectedPath = $initialDir }
    if ($dialog.ShowDialog($form) -eq [System.Windows.Forms.DialogResult]::OK) {
        Write-Output $dialog.SelectedPath
    }
    $form.Dispose()
}
`;

export async function pickFolderNative(initialDir?: string): Promise<PickFolderResultDto> {
  if (process.platform === 'win32') {
    try {
      const encoded = Buffer.from(WINDOWS_PICKER_PS, 'utf16le').toString('base64');
      const { stdout } = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', encoded],
        {
          encoding: 'utf8',
          timeout: 180_000,
          env: {
            ...process.env,
            FORGEDESK_PICK_INITIAL: initialDir?.trim() || '',
          },
        },
      );
      const picked = stdout.trim();
      if (!picked) {
        return { supported: true, cancelled: true, path: null };
      }
      return { supported: true, cancelled: false, path: picked };
    } catch (err) {
      return {
        supported: false,
        cancelled: false,
        path: null,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  if (process.platform === 'darwin') {
    try {
      const { stdout } = await execFileAsync(
        'osascript',
        ['-e', 'POSIX path of (choose folder with prompt "ForgeDesk - Ordner wählen")'],
        { encoding: 'utf8', timeout: 180_000 },
      );
      const picked = stdout.trim().replace(/\/+$/, '');
      return { supported: true, cancelled: !picked, path: picked || null };
    } catch {
      return { supported: true, cancelled: true, path: null };
    }
  }

  // Linux: try zenity if available (headless servers fall back cleanly to built-in folder browser)
  try {
    const { stdout } = await execFileAsync(
      'zenity',
      ['--file-selection', '--directory', '--title=ForgeDesk - Ordner wählen'],
      { encoding: 'utf8', timeout: 180_000 },
    );
    const picked = stdout.trim();
    return { supported: true, cancelled: !picked, path: picked || null };
  } catch {
    return {
      supported: false,
      cancelled: false,
      path: null,
      error: 'Kein nativer Desktop-Dialog verfügbar – nutze den integrierten Ordner-Browser.',
    };
  }
}
