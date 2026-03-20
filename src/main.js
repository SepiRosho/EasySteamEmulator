const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs/promises');
const fsSync = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const MarkdownIt = require('markdown-it');

let mainWindow;
const logBuffer = [];
const guideMarkdownParser = new MarkdownIt({
  html: false,
  linkify: true,
  typographer: true,
  breaks: false
});

function clearLogs() {
  logBuffer.length = 0;
}

function emitLog(level, scope, message) {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    scope,
    message
  };
  logBuffer.push(entry);
  if (logBuffer.length > 400) {
    logBuffer.shift();
  }

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('log:append', entry);
  }
}

function runProcess(executable, args = [], options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      windowsHide: true,
      ...options
    });

    let stdout = '';
    let stderr = '';

    child.stdout?.on('data', (chunk) => {
      stdout += String(chunk);
    });

    child.stderr?.on('data', (chunk) => {
      stderr += String(chunk);
    });

    child.on('error', reject);
    child.on('close', (code) => {
      resolve({ code, stdout, stderr, pid: child.pid });
    });
  });
}

async function terminateSteamProcesses() {
  if (process.platform !== 'win32') {
    emitLog('warn', 'STEAM', 'این قابلیت فقط برای ویندوز فعال است.');
    return;
  }

  const processNames = ['steam.exe', 'steamwebhelper.exe', 'gameoverlayui.exe'];

  for (const name of processNames) {
    const result = await runProcess('taskkill', ['/IM', name, '/F']);
    if (result.code === 0) {
      emitLog('info', 'STEAM', `پردازش ${name} بسته شد.`);
    } else {
      emitLog('info', 'STEAM', `${name} در حال اجرا نبود یا بسته نشد (code=${result.code}).`);
    }
  }
}

function getCorePaths() {
  const appRoot = app.getAppPath();
  const packagedCoreRoot = path.join(process.resourcesPath, 'Core-Files');
  const devCoreRoot = path.join(appRoot, 'Core-Files');
  const coreRoot = fsSync.existsSync(packagedCoreRoot) ? packagedCoreRoot : devCoreRoot;
  const appStateFile = path.join(app.getPath('userData'), 'app-state.json');

  return {
    appRoot,
    coreRoot,
    appStateFile,
    patchMarkerFileName: '.ese-patched.json',
    generatorExe: path.join(coreRoot, '01_Generate_interfaces [OLD GAMES ONLY]', 'generate_interfaces_x64.exe'),
    replaceRoot: path.join(coreRoot, '02_Replace_DLL_File'),
    settingsSource: path.join(coreRoot, '04_Copy_Configs [FIRST TIME ONLY]', 'settings'),
    gseSaves: path.join(app.getPath('appData'), 'GSE Saves')
  };
}

async function readJsonFile(filePath, fallbackValue) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return fallbackValue;
  }
}

async function writeJsonFile(filePath, value) {
  await fs.writeFile(filePath, JSON.stringify(value, null, 2), 'utf8');
}

async function getAppState(corePaths) {
  return readJsonFile(corePaths.appStateFile, { recentGames: [] });
}

async function saveRecentGamePath(corePaths, gameFolder) {
  const state = await getAppState(corePaths);
  const deduped = state.recentGames.filter((item) => item !== gameFolder);
  deduped.unshift(gameFolder);
  state.recentGames = deduped.slice(0, 10);
  await writeJsonFile(corePaths.appStateFile, state);
}

function getConfigsUserPath(corePaths) {
  return path.join(corePaths.gseSaves, 'settings', 'configs.user.ini');
}

async function readUserConfig(corePaths) {
  const configPath = getConfigsUserPath(corePaths);
  const exists = await pathExists(configPath);

  if (!exists) {
    return {
      exists: false,
      path: configPath,
      accountName: '',
      accountSteamId: ''
    };
  }

  const content = await fs.readFile(configPath, 'utf8');
  const accountName = (content.match(/^account_name=(.*)$/m) || [null, ''])[1].trim();
  const accountSteamId = (content.match(/^account_steamid=(.*)$/m) || [null, ''])[1].trim();

  return {
    exists: true,
    path: configPath,
    accountName,
    accountSteamId
  };
}

async function saveUserConfig(corePaths, accountName, accountSteamId) {
  const configPath = getConfigsUserPath(corePaths);
  await fs.mkdir(path.dirname(configPath), { recursive: true });

  let content = '';
  if (await pathExists(configPath)) {
    content = await fs.readFile(configPath, 'utf8');
  } else {
    content = '[user::general]\n\n';
  }

  const updateOrAppend = (raw, key, value) => {
    const line = `${key}=${value}`;
    if (new RegExp(`^${key}=.*$`, 'm').test(raw)) {
      return raw.replace(new RegExp(`^${key}=.*$`, 'm'), line);
    }
    const suffix = raw.endsWith('\n') ? '' : '\n';
    return `${raw}${suffix}${line}\n`;
  };

  content = updateOrAppend(content, 'account_name', accountName);
  content = updateOrAppend(content, 'account_steamid', accountSteamId);
  await fs.writeFile(configPath, content, 'utf8');
}

async function createPatchMarker(gameFolder, corePaths) {
  const markerPath = path.join(gameFolder, corePaths.patchMarkerFileName);
  const data = {
    patchedAt: new Date().toISOString(),
    app: 'EasySteamEmulator'
  };
  await writeJsonFile(markerPath, data);
  return markerPath;
}

async function updateOnlineFixIniIfExists(gameFolder) {
  const onlineFixPath = path.join(gameFolder, 'OnlineFix.ini');
  const exists = await pathExists(onlineFixPath);

  if (!exists) {
    emitLog('info', 'STEP3', 'فایل OnlineFix.ini پیدا نشد؛ این بخش رد شد.');
    return;
  }

  const content = await fs.readFile(onlineFixPath, 'utf8');
  const realMatch = content.match(/^RealAppId=(.+)$/m);
  if (!realMatch) {
    emitLog('warn', 'STEP3', 'کلید RealAppId در OnlineFix.ini پیدا نشد.');
    return;
  }

  const realAppId = realMatch[1].trim();
  let updatedContent;
  if (/^FakeAppId=.+$/m.test(content)) {
    updatedContent = content.replace(/^FakeAppId=.+$/m, `FakeAppId=${realAppId}`);
  } else {
    const suffix = content.endsWith('\n') ? '' : '\n';
    updatedContent = `${content}${suffix}FakeAppId=${realAppId}\n`;
  }

  if (updatedContent !== content) {
    await fs.writeFile(onlineFixPath, updatedContent, 'utf8');
    emitLog('info', 'STEP3', `FakeAppId با RealAppId (${realAppId}) یکسان شد.`);
  } else {
    emitLog('info', 'STEP3', 'FakeAppId از قبل با RealAppId یکسان بود.');
  }
}

async function pathExists(targetPath) {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function getPacketRaftInstallInfo() {
  if (process.platform !== 'win32') {
    return {
      installed: false,
      details: null,
      note: 'Only available on Windows'
    };
  }

  const script = [
    "$ErrorActionPreference='SilentlyContinue'",
    "$paths=@('HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*')",
    "$app=Get-ItemProperty $paths | Where-Object { $_.DisplayName -like '*PacketRaft*' } | Select-Object -First 1 DisplayName,InstallLocation,UninstallString",
    "if ($null -eq $app) { '{\"installed\":false}' } else { $obj=[ordered]@{installed=$true;displayName=$app.DisplayName;installLocation=$app.InstallLocation;uninstallString=$app.UninstallString}; $obj | ConvertTo-Json -Compress }"
  ].join('; ');

  const result = await runProcess('powershell.exe', ['-NoProfile', '-Command', script]);
  if (result.code !== 0 || !result.stdout.trim()) {
    emitLog('warn', 'PACKETRAFT', `Install lookup failed or empty (code=${result.code}).`);
    return {
      installed: false,
      details: null
    };
  }

  try {
    const parsed = JSON.parse(result.stdout.trim());
    return {
      installed: Boolean(parsed.installed),
      details: parsed.installed ? parsed : null
    };
  } catch {
    emitLog('warn', 'PACKETRAFT', 'Install lookup JSON parse failed.');
    return {
      installed: false,
      details: null
    };
  }
}

async function getPacketRaftRuntimeState() {
  if (process.platform !== 'win32') {
    return {
      running: false,
      windowState: 'UnsupportedPlatform',
      process: null
    };
  }

  const script = [
    "Add-Type @'",
    "using System;",
    "using System.Runtime.InteropServices;",
    "public static class WinApi { [DllImport(\"user32.dll\")] public static extern bool IsIconic(IntPtr hWnd); }",
    "'@",
    "$p=Get-Process | Where-Object { $_.ProcessName -like 'PacketRaft*' } | Select-Object -First 1 Id,ProcessName,MainWindowHandle",
    "if ($null -eq $p) { '{\"running\":false,\"windowState\":\"NotRunning\"}' }",
    "elseif ($p.MainWindowHandle -eq 0) { $obj=[ordered]@{running=$true;windowState='BackgroundOrTrayLike';processName=$p.ProcessName;pid=$p.Id}; $obj | ConvertTo-Json -Compress }",
    "elseif ([WinApi]::IsIconic([IntPtr]$p.MainWindowHandle)) { $obj=[ordered]@{running=$true;windowState='Minimized';processName=$p.ProcessName;pid=$p.Id}; $obj | ConvertTo-Json -Compress }",
    "else { $obj=[ordered]@{running=$true;windowState='VisibleWindow';processName=$p.ProcessName;pid=$p.Id}; $obj | ConvertTo-Json -Compress }"
  ].join('; ');

  const result = await runProcess('powershell.exe', ['-NoProfile', '-Command', script]);
  if (result.code !== 0 || !result.stdout.trim()) {
    emitLog('warn', 'PACKETRAFT', `Runtime lookup failed or empty (code=${result.code}).`);
    return {
      running: false,
      windowState: 'Unknown',
      process: null
    };
  }

  try {
    const parsed = JSON.parse(result.stdout.trim());
    return {
      running: Boolean(parsed.running),
      windowState: parsed.windowState || 'Unknown',
      process: parsed.running
        ? {
            processName: parsed.processName,
            pid: parsed.pid
          }
        : null
    };
  } catch {
    emitLog('warn', 'PACKETRAFT', 'Runtime lookup JSON parse failed.');
    return {
      running: false,
      windowState: 'Unknown',
      process: null
    };
  }
}

async function getPacketRaftState() {
  const installInfo = await getPacketRaftInstallInfo();
  const runtimeState = await getPacketRaftRuntimeState();

  return {
    installed: installInfo.installed,
    install: installInfo.details,
    running: runtimeState.running,
    windowState: runtimeState.windowState,
    process: runtimeState.process
  };
}

async function findPacketRaftExecutable(searchRoot, maxDepth = 3, depth = 0) {
  if (!searchRoot || !(await pathExists(searchRoot)) || depth > maxDepth) {
    return null;
  }

  const entries = await fs.readdir(searchRoot, { withFileTypes: true });

  for (const entry of entries) {
    if (!entry.isFile()) {
      continue;
    }

    const lower = entry.name.toLowerCase();
    if (lower.endsWith('.exe') && lower.includes('packetraft') && !lower.includes('unins') && !lower.includes('uninstall')) {
      return path.join(searchRoot, entry.name);
    }
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue;
    }

    const nested = await findPacketRaftExecutable(path.join(searchRoot, entry.name), maxDepth, depth + 1);
    if (nested) {
      return nested;
    }
  }

  return null;
}

function extractExePath(rawCommand) {
  const raw = String(rawCommand || '').trim();
  if (!raw) {
    return null;
  }

  const quoted = raw.match(/"([^"]+\.exe)"/i);
  if (quoted && !quoted[1].toLowerCase().includes('unins') && !quoted[1].toLowerCase().includes('uninstall')) {
    return quoted[1];
  }

  const plain = raw.match(/^([^\s]+\.exe)/i);
  if (plain && !plain[1].toLowerCase().includes('unins') && !plain[1].toLowerCase().includes('uninstall')) {
    return plain[1];
  }

  return null;
}

async function resolvePacketRaftExecutable() {
  const installInfo = await getPacketRaftInstallInfo();
  const details = installInfo.details;

  if (!installInfo.installed || !details) {
    return null;
  }

  const uninstallExe = extractExePath(details.uninstallString);
  if (uninstallExe && (await pathExists(uninstallExe))) {
    const folder = path.dirname(uninstallExe);
    const candidate = await findPacketRaftExecutable(folder, 2);
    if (candidate) {
      return candidate;
    }
  }

  if (details.installLocation && (await pathExists(details.installLocation))) {
    const directCandidate = path.join(details.installLocation, 'PacketRaft.exe');
    if (await pathExists(directCandidate)) {
      return directCandidate;
    }

    const discovered = await findPacketRaftExecutable(details.installLocation, 3);
    if (discovered) {
      return discovered;
    }
  }

  const fallbackRoots = [
    process.env.PROGRAMFILES,
    process.env['PROGRAMFILES(X86)'],
    process.env.LOCALAPPDATA
  ].filter(Boolean);

  for (const root of fallbackRoots) {
    const candidateFolders = [
      path.join(root, 'PacketRaft'),
      path.join(root, 'Packet Raft')
    ];

    for (const folder of candidateFolders) {
      if (!(await pathExists(folder))) {
        continue;
      }

      const direct = path.join(folder, 'PacketRaft.exe');
      if (await pathExists(direct)) {
        return direct;
      }

      const discovered = await findPacketRaftExecutable(folder, 3);
      if (discovered) {
        return discovered;
      }
    }
  }

  return null;
}

async function focusPacketRaftWindow(pid) {
  if (!pid) {
    return;
  }

  const script = [
    'Add-Type -AssemblyName Microsoft.VisualBasic',
    `[Microsoft.VisualBasic.Interaction]::AppActivate(${pid}) | Out-Null`
  ].join('; ');

  await runProcess('powershell.exe', ['-NoProfile', '-Command', script]);
}

async function openOrFocusPacketRaft() {
  try {
    emitLog('info', 'PACKETRAFT', 'Open/focus request received.');

    const runtime = await getPacketRaftRuntimeState();
    emitLog('info', 'PACKETRAFT', `Runtime state: running=${runtime.running} window=${runtime.windowState}`);

    if (runtime.running && runtime.process?.pid) {
      await focusPacketRaftWindow(runtime.process.pid);
      emitLog('info', 'PACKETRAFT', `Focused existing process (pid=${runtime.process.pid}).`);
      return {
        success: true,
        action: 'focused',
        pid: runtime.process.pid,
        windowState: runtime.windowState
      };
    }

    const executablePath = await resolvePacketRaftExecutable();
    if (!executablePath) {
      const installerPath = path.join(getCorePaths().coreRoot, '05_Next_Steps', 'PacketRaft-Installer.exe');
      if (!(await pathExists(installerPath))) {
        emitLog('error', 'PACKETRAFT', 'Executable not found and installer file is missing.');
        return {
          success: false,
          action: 'missing',
          error: 'PacketRaft پیدا نشد و فایل نصب‌کننده هم موجود نیست.'
        };
      }

      emitLog('warn', 'PACKETRAFT', `PacketRaft not found. Launching installer: ${installerPath}`);
      const installer = spawn(installerPath, [], {
        cwd: path.dirname(installerPath),
        detached: true,
        windowsHide: false,
        stdio: 'ignore'
      });
      installer.unref();

      return {
        success: true,
        action: 'installer-launched',
        installerPath,
        pid: installer.pid
      };
    }

    emitLog('info', 'PACKETRAFT', `Launching executable: ${executablePath}`);
    const launched = spawn(executablePath, [], {
      cwd: path.dirname(executablePath),
      detached: true,
      windowsHide: false,
      stdio: 'ignore'
    });
    launched.unref();

    emitLog('info', 'PACKETRAFT', `Launch command sent (pid=${launched.pid || 'unknown'}).`);
    return {
      success: true,
      action: 'launched',
      executablePath,
      pid: launched.pid
    };
  } catch (error) {
    emitLog('error', 'PACKETRAFT', `Open/focus failed: ${error.message || String(error)}`);
    return {
      success: false,
      action: 'error',
      error: error.message || String(error)
    };
  }
}

function getPacketRaftConnectionIntro() {
  const imagePath = path.join(getCorePaths().coreRoot, 'images', 'PacketRaft-LAN-logo.png');

  return {
    guideText: 'از داخل برنامه PacketRaft این گزینه رو از لیست بازی‌ها انتخاب کن و اتصال رو انجام بده.',
    imageUrl: pathToFileURL(imagePath).href,
    imagePath,
    imageExists: fsSync.existsSync(imagePath)
  };
}

function getBroadcastSettingsPaths() {
  const roamingPath = app.getPath('appData');
  const settingsPath = path.join(roamingPath, 'Goldberg SteamEmu Saves', 'settings');
  const broadcastFilePath = path.join(settingsPath, 'custom_broadcasts.txt');

  return {
    roamingPath,
    settingsPath,
    broadcastFilePath
  };
}

async function prepareBroadcastFile() {
  try {
    const paths = getBroadcastSettingsPaths();
    await fs.mkdir(paths.settingsPath, { recursive: true });
    await fs.writeFile(paths.broadcastFilePath, '', 'utf8');
    emitLog('info', 'PACKETRAFT', `Broadcast file prepared: ${paths.broadcastFilePath}`);

    return {
      success: true,
      ...paths
    };
  } catch (error) {
    emitLog('error', 'PACKETRAFT', `prepareBroadcastFile failed: ${error.message || String(error)}`);
    return {
      success: false,
      error: error.message || String(error)
    };
  }
}

async function saveBroadcastIps(ips) {
  const paths = getBroadcastSettingsPaths();
  await fs.mkdir(paths.settingsPath, { recursive: true });

  const cleaned = (Array.isArray(ips) ? ips : [])
    .map((item) => String(item || '').trim())
    .filter((item) => item.length > 0);

  const content = cleaned.join('\n');
  await fs.writeFile(paths.broadcastFilePath, content, 'utf8');

  return {
    success: true,
    count: cleaned.length,
    ...paths
  };
}

async function readGuideContent() {
  const guidePath = path.join(app.getAppPath(), 'src', 'renderer', 'guide-content.md');

  const normalizeGuideMarkdownLinks = (markdownText) => {
    return String(markdownText || '').replace(/\[([^\]]+)\]\[(https?:\/\/[^\]\s]+)\]/g, '[$1]($2)');
  };

  try {
    const content = await fs.readFile(guidePath, 'utf8');
    const normalizedContent = normalizeGuideMarkdownLinks(content);
    const html = guideMarkdownParser.render(normalizedContent);
    return {
      success: true,
      content,
      html,
      path: guidePath
    };
  } catch {
    const content = 'راهنما در حال آماده‌سازی است.\n\nمحتوای این بخش را می‌توانید بعداً از فایل guide-content.md ویرایش کنید.';
    return {
      success: true,
      content,
      html: guideMarkdownParser.render(content),
      path: guidePath
    };
  }
}

async function findGameExecutable(gameFolder) {
  const entries = await fs.readdir(gameFolder, { withFileTypes: true });
  const exeFiles = entries
    .filter((item) => item.isFile() && item.name.toLowerCase().endsWith('.exe'))
    .map((item) => item.name);

  if (exeFiles.length === 0) {
    return null;
  }

  const folderName = path.basename(gameFolder).toLowerCase();
  const exact = exeFiles.find((name) => path.parse(name).name.toLowerCase() === folderName);
  if (exact) {
    return path.join(gameFolder, exact);
  }

  const nonLaunchers = exeFiles.find((name) => {
    const lower = name.toLowerCase();
    return !lower.includes('launcher') && !lower.includes('unins') && !lower.includes('setup');
  });

  return path.join(gameFolder, nonLaunchers || exeFiles[0]);
}

async function evaluateGameFolder(gameFolder) {
  const steamApi32 = path.join(gameFolder, 'steam_api.dll');
  const steamApi64 = path.join(gameFolder, 'steam_api64.dll');

  const has32 = await pathExists(steamApi32);
  const has64 = await pathExists(steamApi64);
  const markerPath = path.join(gameFolder, getCorePaths().patchMarkerFileName);

  return {
    has32,
    has64,
    hasSteamApi: has32 || has64,
    isPatched: await pathExists(markerPath),
    steamApi32,
    steamApi64,
    gameExe: await findGameExecutable(gameFolder)
  };
}

async function stepGenerateInterfaces(gameFolder, evaluation, corePaths) {
  emitLog('info', 'STEP1', 'شروع تولید فایل steam_interfaces.txt');
  if (!evaluation.hasSteamApi) {
    throw new Error('فایل steam_api.dll یا steam_api64.dll پیدا نشد.');
  }

  if (!(await pathExists(corePaths.generatorExe))) {
    throw new Error('فایل generate_interfaces_x64.exe پیدا نشد.');
  }

  const sourceDll = evaluation.has64 ? evaluation.steamApi64 : evaluation.steamApi32;
  emitLog('info', 'STEP1', `ورودی ابزار: ${sourceDll}`);

  const generatorFolder = path.dirname(corePaths.generatorExe);
  const generatorWorkDir = path.join(app.getPath('temp'), 'easy-steam-emulator-generator');
  await fs.mkdir(generatorWorkDir, { recursive: true });
  const tempGeneratedPath = path.join(generatorWorkDir, 'steam_interfaces.txt');
  if (await pathExists(tempGeneratedPath)) {
    await fs.unlink(tempGeneratedPath);
  }

  const run = await runProcess(corePaths.generatorExe, [sourceDll], {
    cwd: generatorWorkDir
  });

  if (run.code !== 0) {
    throw new Error(`اجرای generate_interfaces_x64.exe با خطا متوقف شد (code=${run.code}).`);
  }

  const outputCandidates = [
    tempGeneratedPath,
    path.join(gameFolder, 'steam_interfaces.txt'),
    path.join(generatorFolder, 'steam_interfaces.txt')
  ];

  const generatedPath = outputCandidates.find((candidate) => fsSync.existsSync(candidate));
  if (!generatedPath) {
    throw new Error('فایل steam_interfaces.txt ساخته نشد.');
  }

  const steamSettingsDir = path.join(gameFolder, 'steam_settings');
  await fs.mkdir(steamSettingsDir, { recursive: true });
  await fs.copyFile(generatedPath, path.join(steamSettingsDir, 'steam_interfaces.txt'));

  emitLog('info', 'STEP1', 'فایل steam_interfaces.txt در steam_settings کپی شد.');
}

async function stepReplaceDlls(gameFolder, evaluation, corePaths) {
  emitLog('info', 'STEP2', 'شروع جایگزینی فایل‌های DLL');

  const filesToCopy = [];
  if (evaluation.has64) {
    filesToCopy.push(
      path.join(corePaths.replaceRoot, 'x64', 'steam_api64.dll'),
      path.join(corePaths.replaceRoot, 'x64', 'steamclient64.dll')
    );
  }

  if (evaluation.has32) {
    filesToCopy.push(
      path.join(corePaths.replaceRoot, 'x32', 'steam_api.dll'),
      path.join(corePaths.replaceRoot, 'x32', 'steamclient.dll')
    );
  }

  for (const sourcePath of filesToCopy) {
    if (!(await pathExists(sourcePath))) {
      throw new Error(`فایل مورد نیاز پیدا نشد: ${sourcePath}`);
    }

    const destination = path.join(gameFolder, path.basename(sourcePath));
    await fs.copyFile(sourcePath, destination);
    emitLog('info', 'STEP2', `${path.basename(sourcePath)} جایگزین شد.`);
  }
}

async function killProcessByPid(pid) {
  if (!pid || process.platform !== 'win32') {
    return;
  }

  await runProcess('taskkill', ['/PID', String(pid), '/T', '/F']);
}

async function waitForGseFolder(gseSavesPath, timeoutMs = 120000, intervalMs = 1000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await pathExists(gseSavesPath)) {
      return true;
    }

    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }

  return false;
}

async function stepRunGameFirstTime(gameFolder, gameExePath, gseSavesPath) {
  const gseExistedBefore = await pathExists(gseSavesPath);
  emitLog('info', 'STEP3', `وضعیت اولیه GSE Saves: ${gseExistedBefore ? 'موجود' : 'ناموجود'}`);

  if (gseExistedBefore) {
    emitLog('info', 'STEP3', 'نیازی به اجرای مرحله ساخت اولیه نیست.');
    await updateOnlineFixIniIfExists(gameFolder);
    return { gseExistedBefore };
  }

  if (!gameExePath) {
    throw new Error('فایل exe بازی برای اجرای اولیه پیدا نشد.');
  }

  emitLog('info', 'STEP3', `اجرای اولیه بازی: ${path.basename(gameExePath)}`);

  const gameProcess = spawn(gameExePath, [], {
    cwd: gameFolder,
    windowsHide: true,
    stdio: 'ignore'
  });

  const created = await waitForGseFolder(gseSavesPath);

  if (created) {
    emitLog('info', 'STEP3', 'فولدر GSE Saves ساخته شد. بازی بسته می‌شود.');
    await killProcessByPid(gameProcess.pid);
    await updateOnlineFixIniIfExists(gameFolder);
  } else {
    await killProcessByPid(gameProcess.pid);
    throw new Error('در زمان مشخص، فولدر GSE Saves ساخته نشد.');
  }

  return { gseExistedBefore };
}

async function stepCopySettingsIfNeeded(gseExistedBefore, corePaths) {
  emitLog('info', 'STEP4', 'بررسی کپی تنظیمات');

  if (gseExistedBefore) {
    emitLog('info', 'STEP4', 'GSE Saves از قبل موجود بود؛ کپی تنظیمات رد شد.');
    return;
  }

  if (!(await pathExists(corePaths.settingsSource))) {
    throw new Error('پوشه settings مرحله ۴ پیدا نشد.');
  }

  await fs.mkdir(corePaths.gseSaves, { recursive: true });
  const gseSettingsTarget = path.join(corePaths.gseSaves, 'settings');
  await fs.mkdir(gseSettingsTarget, { recursive: true });
  await fs.cp(corePaths.settingsSource, gseSettingsTarget, {
    recursive: true,
    force: true
  });

  emitLog('info', 'STEP4', 'محتوای settings در GSE Saves/settings کپی شد (بدون حذف فایل‌های دیگر).');
}

function createWindow() {
  const width = 1280;
  const height = 880;

  mainWindow = new BrowserWindow({
    width,
    height,
    minWidth: 1100,
    minHeight: 760,
    resizable: true,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

function registerIpcHandlers() {
  ipcMain.handle('workflow:getInitialState', async () => {
    const corePaths = getCorePaths();
    const gseExists = await pathExists(corePaths.gseSaves);
    const state = await getAppState(corePaths);
    const userConfig = await readUserConfig(corePaths);

    return {
      gseSaves: corePaths.gseSaves,
      gseExists,
      logs: logBuffer,
      recentGames: state.recentGames,
      userConfig
    };
  });

  ipcMain.handle('workflow:clearLogs', async () => {
    clearLogs();
    return { success: true };
  });

  ipcMain.handle('workflow:selectGameFolder', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory'],
      title: 'انتخاب پوشه بازی'
    });

    if (result.canceled || result.filePaths.length === 0) {
      return { canceled: true };
    }

    const gameFolder = result.filePaths[0];
    const evaluation = await evaluateGameFolder(gameFolder);

    return {
      canceled: false,
      gameFolder,
      evaluation
    };
  });

  ipcMain.handle('workflow:selectRecentGame', async (_event, gameFolder) => {
    const exists = await pathExists(gameFolder);
    if (!exists) {
      return {
        success: false,
        error: 'مسیر بازی دیگر موجود نیست.'
      };
    }

    const evaluation = await evaluateGameFolder(gameFolder);
    return {
      success: true,
      gameFolder,
      evaluation
    };
  });

  ipcMain.handle('workflow:runRecentGame', async (_event, gameFolder) => {
    try {
      const exists = await pathExists(gameFolder);
      if (!exists) {
        return {
          success: false,
          error: 'مسیر این بازی پیدا نشد.'
        };
      }

      const gameExe = await findGameExecutable(gameFolder);
      if (!gameExe) {
        return {
          success: false,
          error: 'فایل اجرایی بازی در این مسیر پیدا نشد.'
        };
      }

      const gameProcess = spawn(gameExe, [], {
        cwd: gameFolder,
        detached: true,
        windowsHide: true,
        stdio: 'ignore'
      });

      gameProcess.unref();
      emitLog('info', 'LAUNCH', `Game launched: ${path.basename(gameExe)}`);

      return {
        success: true,
        gameExe
      };
    } catch (error) {
      return {
        success: false,
        error: error.message || String(error)
      };
    }
  });

  ipcMain.handle('packetraft:getState', async () => {
    return getPacketRaftState();
  });

  ipcMain.handle('packetraft:openOrFocus', async () => {
    try {
      return await openOrFocusPacketRaft();
    } catch (error) {
      emitLog('error', 'PACKETRAFT', `IPC open/focus handler failed: ${error.message || String(error)}`);
      return {
        success: false,
        action: 'error',
        error: error.message || String(error)
      };
    }
  });

  ipcMain.handle('packetraft:getConnectionIntro', async () => {
    return getPacketRaftConnectionIntro();
  });

  ipcMain.handle('packetraft:prepareBroadcastFile', async () => {
    return prepareBroadcastFile();
  });

  ipcMain.handle('packetraft:saveBroadcastIps', async (_event, payload) => {
    return saveBroadcastIps(payload?.ips || []);
  });

  ipcMain.handle('guide:getContent', async () => {
    return readGuideContent();
  });

  ipcMain.handle('guide:openExternal', async (_event, rawUrl) => {
    const url = String(rawUrl || '').trim();
    if (!/^https?:\/\//i.test(url)) {
      return { success: false };
    }

    await shell.openExternal(url);
    return { success: true };
  });

  ipcMain.handle('user:getConfig', async () => {
    const corePaths = getCorePaths();
    return readUserConfig(corePaths);
  });

  ipcMain.handle('user:saveConfig', async (_event, payload) => {
    const corePaths = getCorePaths();
    const accountName = String(payload?.accountName || '').trim();
    const accountSteamId = String(payload?.accountSteamId || '').trim();

    await saveUserConfig(corePaths, accountName, accountSteamId);
    emitLog('info', 'PROFILE', 'اطلاعات پروفایل ذخیره شد.');

    return {
      success: true,
      userConfig: await readUserConfig(corePaths)
    };
  });

  ipcMain.handle('workflow:run', async (_event, gameFolder) => {
    try {
      emitLog('info', 'WORKFLOW', 'شروع فرآیند پچ');
      const corePaths = getCorePaths();
      const evaluation = await evaluateGameFolder(gameFolder);

      if (!evaluation.hasSteamApi) {
        throw new Error('steam_api.dll یا steam_api64.dll در پوشه بازی پیدا نشد.');
      }

      await stepGenerateInterfaces(gameFolder, evaluation, corePaths);
      await stepReplaceDlls(gameFolder, evaluation, corePaths);
      const step3 = await stepRunGameFirstTime(gameFolder, evaluation.gameExe, corePaths.gseSaves);
      await stepCopySettingsIfNeeded(step3.gseExistedBefore, corePaths);
      const markerPath = await createPatchMarker(gameFolder, corePaths);
      await saveRecentGamePath(corePaths, gameFolder);
      emitLog('info', 'WORKFLOW', `نشانگر پچ ساخته شد: ${markerPath}`);

      emitLog('info', 'WORKFLOW', 'فرآیند با موفقیت کامل شد.');
      return {
        success: true,
        gseExistedBefore: step3.gseExistedBefore,
        gseSaves: corePaths.gseSaves,
        recentGames: (await getAppState(corePaths)).recentGames
      };
    } catch (error) {
      emitLog('error', 'WORKFLOW', error.message || String(error));
      return {
        success: false,
        error: error.message || String(error)
      };
    }
  });
}

app.whenReady().then(() => {
  registerIpcHandlers();
  createWindow();
  emitLog('info', 'SYSTEM', `سیستم عامل: ${os.platform()} ${os.release()}`);
  emitLog('info', 'SYSTEM', 'برای جلوگیری از تداخل، پردازش‌های استیم بررسی و در صورت نیاز بسته می‌شوند.');
  terminateSteamProcesses();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});