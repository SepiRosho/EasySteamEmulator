const stepBadges = {
  1: document.getElementById('step-1'),
  2: document.getElementById('step-2'),
  3: document.getElementById('step-3'),
  4: document.getElementById('step-4')
};

const pickFolderBtn = document.getElementById('pick-folder-btn');
const startBtn = document.getElementById('start-btn');
const selectedFolderText = document.getElementById('selected-folder');
const validationText = document.getElementById('validation-text');
const gsePathText = document.getElementById('gse-path');
const gseState = document.getElementById('gse-state');
const logPanel = document.getElementById('log-panel');
const clearLogBtn = document.getElementById('clear-log-btn');
const recentGamesEl = document.getElementById('recent-games');

const accountNameInput = document.getElementById('account-name-input');
const steamIdInput = document.getElementById('steam-id-input');
const saveProfileBtn = document.getElementById('save-profile-btn');
const profileStatus = document.getElementById('profile-status');

const hostBtn = document.getElementById('host-btn');
const joinBtn = document.getElementById('join-btn');
const packetraftConnectBtn = document.getElementById('packetraft-connect-btn');
const appRoot = document.querySelector('.app');
const guideBtn = document.getElementById('guide-btn');
const supportBtn = document.getElementById('support-btn');
const guideOverlay = document.getElementById('guide-overlay');
const guideCloseBtn = document.getElementById('guide-close-btn');
const guideContent = document.getElementById('guide-content');
const packetraftOverlay = document.getElementById('packetraft-overlay');
const packetraftStage1 = document.getElementById('packetraft-stage-1');
const packetraftStage2 = document.getElementById('packetraft-stage-2');
const packetraftStage3 = document.getElementById('packetraft-stage-3');
const packetraftIntroImage = document.getElementById('packetraft-intro-image');
const packetraftIntroText = document.getElementById('packetraft-intro-text');
const packetraftNextBtn = document.getElementById('packetraft-next-btn');
const packetraftStage2Title = document.getElementById('packetraft-stage2-title');
const packetraftStage2Guide = document.getElementById('packetraft-stage2-guide');
const packetraftJoinBox = document.getElementById('packetraft-join-box');
const packetraftHostBox = document.getElementById('packetraft-host-box');
const packetraftJoinIpInput = document.getElementById('packetraft-join-ip-input');
const packetraftHostIpsInput = document.getElementById('packetraft-host-ips-input');
const packetraftSaveBtn = document.getElementById('packetraft-save-btn');
const packetraftStage2Error = document.getElementById('packetraft-stage2-error');
const sectionStep1 = document.getElementById('section-step-1');
const sectionStep2 = document.getElementById('section-step-2');
const sectionStep3 = document.getElementById('section-step-3');

const DEFAULT_ACCOUNT_NAME = 'gse orca';

let selectedFolder = '';
let isBusy = false;
let recentGames = [];
let userConfig = {
  accountName: '',
  accountSteamId: ''
};
let connectionMode = '';

const packetraftStage2Copy = {
  host: {
    title: 'مرحله دوم - میزبان',
    guide: 'آیپی همه رفیقات که قراره جوینت بشن رو اینجا بزار. دقت کن که حتما باید آیپی ای که برنامه پکت رفت گرفتن رو بزاری.'
  },
  join: {
    title: 'مرحله دوم - جوین',
    guide: 'آیپی کسی که میخوای جوینش بشی رو وارد کن. دقت کن که حتما باید آیپی ای که برنامه پکت رفت گرفته رو بزاری.'
  }
};

function isValidIpAddress(ip) {
  const value = String(ip || '').trim();
  const parts = value.split('.');

  if (parts.length !== 4) {
    return false;
  }

  return parts.every((part) => {
    if (!/^\d+$/.test(part)) {
      return false;
    }

    const number = Number(part);
    return number >= 0 && number <= 255;
  });
}

function setPacketRaftError(message) {
  if (!message) {
    packetraftStage2Error.hidden = true;
    packetraftStage2Error.textContent = '';
    return;
  }

  packetraftStage2Error.hidden = false;
  packetraftStage2Error.textContent = message;
}

function setBadge(element, label, mode) {
  element.textContent = label;
  element.className = `status-badge ${mode}`;
}

function resetSteps() {
  setBadge(stepBadges[1], 'در انتظار', 'neutral');
  setBadge(stepBadges[2], 'در انتظار', 'neutral');
  setBadge(stepBadges[3], 'در انتظار', 'neutral');
  setBadge(stepBadges[4], 'در انتظار', 'neutral');
}

function renderLog(entry) {
  const wrapper = document.createElement('div');
  wrapper.className = `log-item ${entry.level}`;

  const time = document.createElement('span');
  time.className = 'log-time';
  time.textContent = new Date(entry.timestamp).toLocaleTimeString('fa-IR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });

  const scope = document.createElement('span');
  scope.className = 'log-scope';
  scope.textContent = entry.scope;

  const message = document.createElement('span');
  message.className = 'log-msg';
  message.textContent = entry.message;

  wrapper.append(time, scope, message);
  logPanel.appendChild(wrapper);
  logPanel.scrollTop = logPanel.scrollHeight;
}

function clearLogPanel() {
  logPanel.innerHTML = '';
}

function setRunning(step) {
  setBadge(stepBadges[step], 'در حال اجرا', 'running');
}

function setSuccess(step) {
  setBadge(stepBadges[step], 'انجام شد', 'success');
}

function setError(step) {
  setBadge(stepBadges[step], 'خطا', 'error');
}

function setBusyState(busy) {
  isBusy = busy;
  pickFolderBtn.disabled = busy;
  startBtn.disabled = busy || !selectedFolder;
}

function isDefaultAccountName(name) {
  return String(name || '').trim().toLowerCase() === DEFAULT_ACCOUNT_NAME;
}

function clearGuidanceGlow() {
  sectionStep1.classList.remove('guide-glow');
  sectionStep2.classList.remove('guide-glow');
  sectionStep3.classList.remove('guide-glow');
}

function applyGuidanceGlow(stepNumber) {
  clearGuidanceGlow();

  if (stepNumber === 1) {
    sectionStep1.classList.add('guide-glow');
  }

  if (stepNumber === 2) {
    sectionStep2.classList.add('guide-glow');
  }

  if (stepNumber === 3) {
    sectionStep3.classList.add('guide-glow');
  }
}

function updateValidation(evaluation) {
  if (!evaluation.hasSteamApi) {
    validationText.textContent = 'این پوشه برای پچ مناسب نیست؛ فایل steam_api پیدا نشد.';
    validationText.className = 'status-badge error';
    startBtn.disabled = true;
    return;
  }

  const arch = evaluation.has64 ? 'x64' : 'x32';
  if (evaluation.isPatched) {
    validationText.textContent = `این بازی قبلاً پچ شده (${arch})`;
    validationText.className = 'status-badge patched';
    setBadge(stepBadges[1], 'از قبل انجام شده', 'success');
    setBadge(stepBadges[2], 'از قبل انجام شده', 'success');
    setBadge(stepBadges[3], 'از قبل انجام شده', 'success');
    setBadge(stepBadges[4], 'از قبل انجام شده', 'success');
  } else {
    validationText.textContent = `همه‌چیز اوکیه (${arch}) • آماده شروع پچ`;
    validationText.className = 'status-badge success';
  }

  startBtn.disabled = isBusy || evaluation.isPatched;
}

function handleWorkflowLogs(entry) {
  renderLog(entry);

  if (entry.scope === 'STEP1') {
    setRunning(1);
  }

  if (entry.scope === 'STEP2') {
    if (stepBadges[1].classList.contains('running')) {
      setSuccess(1);
    }
    setRunning(2);
  }

  if (entry.scope === 'STEP3') {
    if (stepBadges[2].classList.contains('running')) {
      setSuccess(2);
    }
    setRunning(3);
  }

  if (entry.scope === 'STEP4') {
    if (stepBadges[3].classList.contains('running')) {
      setSuccess(3);
    }
    setRunning(4);
  }

  if (entry.scope === 'WORKFLOW' && entry.level === 'error') {
    for (const key of [1, 2, 3, 4]) {
      if (stepBadges[key].classList.contains('running')) {
        setError(key);
        break;
      }
    }
  }

  if (entry.scope === 'WORKFLOW' && entry.level === 'info' && entry.message.includes('کامل شد')) {
    for (const key of [1, 2, 3, 4]) {
      if (stepBadges[key].classList.contains('running')) {
        setSuccess(key);
      }
    }
  }
}

function resetWorkflowUi() {
  resetSteps();
  validationText.textContent = 'اینجا می‌تونی گیم مورد نظرت رو انتخاب کنی...';
  validationText.className = 'status-badge neutral';
  clearLogPanel();
}

function animateUiReset() {
  appRoot.classList.add('is-resetting');
  setTimeout(() => {
    appRoot.classList.remove('is-resetting');
  }, 180);
}

function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderGuideMarkdown(markdownText) {
  const source = String(markdownText || '').replace(/\r\n/g, '\n');

  const codeBlocks = [];
  let withCodePlaceholders = source.replace(/```([\s\S]*?)```/g, (_match, code) => {
    const token = `__CODE_BLOCK_${codeBlocks.length}__`;
    codeBlocks.push(`<pre><code>${escapeHtml(code.trim())}</code></pre>`);
    return token;
  });

  const lines = withCodePlaceholders.split('\n');
  const htmlParts = [];
  let inList = false;

  const applyInline = (line) => {
    let processed = escapeHtml(line);
    processed = processed.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    processed = processed.replace(/\*(.+?)\*/g, '<em>$1</em>');
    processed = processed.replace(/`([^`]+)`/g, '<code>$1</code>');
    processed = processed.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>');
    return processed;
  };

  const closeListIfNeeded = () => {
    if (inList) {
      htmlParts.push('</ul>');
      inList = false;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (!line) {
      closeListIfNeeded();
      continue;
    }

    const h3 = line.match(/^###\s+(.+)/);
    if (h3) {
      closeListIfNeeded();
      htmlParts.push(`<h3>${applyInline(h3[1])}</h3>`);
      continue;
    }

    const h2 = line.match(/^##\s+(.+)/);
    if (h2) {
      closeListIfNeeded();
      htmlParts.push(`<h2>${applyInline(h2[1])}</h2>`);
      continue;
    }

    const h1 = line.match(/^#\s+(.+)/);
    if (h1) {
      closeListIfNeeded();
      htmlParts.push(`<h1>${applyInline(h1[1])}</h1>`);
      continue;
    }

    if (/^[-*]\s+/.test(line)) {
      if (!inList) {
        htmlParts.push('<ul>');
        inList = true;
      }
      htmlParts.push(`<li>${applyInline(line.replace(/^[-*]\s+/, ''))}</li>`);
      continue;
    }

    if (/^\d+\.\s+/.test(line)) {
      closeListIfNeeded();
      htmlParts.push(`<p class="guide-ordered">${applyInline(line)}</p>`);
      continue;
    }

    closeListIfNeeded();
    htmlParts.push(`<p>${applyInline(line)}</p>`);
  }

  closeListIfNeeded();

  let html = htmlParts.join('');
  for (let index = 0; index < codeBlocks.length; index += 1) {
    const token = `__CODE_BLOCK_${index}__`;
    html = html.replace(token, codeBlocks[index]);
  }

  return html;
}

function syncOverlayBlur() {
  const isGuideOpen = guideOverlay && !guideOverlay.hidden;
  const isPacketRaftOpen = packetraftOverlay && !packetraftOverlay.hidden;

  if (isGuideOpen || isPacketRaftOpen) {
    appRoot.classList.add('blurred');
  } else {
    appRoot.classList.remove('blurred');
  }
}

async function openGuideModal() {
  if (!guideOverlay || !guideContent) {
    return;
  }

  const guide = await window.easySteamApi.getGuideContent();
  guideContent.innerHTML = guide?.html || renderGuideMarkdown(guide?.content || 'راهنما در دسترس نیست.');
  guideOverlay.hidden = false;
  syncOverlayBlur();
}

function closeGuideModal() {
  if (!guideOverlay) {
    return;
  }

  guideOverlay.hidden = true;
  syncOverlayBlur();
}

function setPacketRaftStage(stage) {
  if (stage === 1) {
    packetraftStage1.hidden = false;
    packetraftStage2.hidden = true;
    packetraftStage3.hidden = true;
    packetraftNextBtn.textContent = 'متوجه شدم';
    packetraftNextBtn.hidden = false;
    return;
  }

  if (stage === 2) {
    packetraftStage1.hidden = true;
    packetraftStage2.hidden = false;
    packetraftStage3.hidden = true;
    packetraftNextBtn.hidden = true;
    return;
  }

  packetraftStage1.hidden = true;
  packetraftStage2.hidden = true;
  packetraftStage3.hidden = false;
  packetraftNextBtn.hidden = false;
  packetraftNextBtn.textContent = 'بستن';
}

async function openPacketRaftModal() {
  setPacketRaftStage(1);
  setPacketRaftError('');
  packetraftJoinIpInput.value = '';
  packetraftHostIpsInput.value = '';

  const intro = await window.easySteamApi.getPacketRaftConnectionIntro();
  const baseGuideText = String(intro?.guideText || '').trim();
  const modeSuffix = connectionMode === 'join'
    ? 'بعد از اتصال، آی‌پی خودت رو برای رفیقی که هاست شده بفرست.'
    : 'بعد از اتصال، آی‌پی خودت رو برای دوستایی که می‌خوان جوین بشن بفرست.';
  packetraftIntroText.textContent = baseGuideText
    ? `${baseGuideText}\n${modeSuffix}`
    : modeSuffix;

  if (intro?.imageExists && intro?.imageUrl) {
    packetraftIntroImage.src = intro.imageUrl;
    packetraftIntroImage.hidden = false;
  } else {
    packetraftIntroImage.hidden = true;
  }

  const stage2 = packetraftStage2Copy[connectionMode] || packetraftStage2Copy.join;
  packetraftStage2Title.textContent = stage2.title;
  packetraftStage2Guide.textContent = stage2.guide;

  if (connectionMode === 'host') {
    packetraftHostBox.hidden = false;
    packetraftJoinBox.hidden = true;
  } else {
    packetraftHostBox.hidden = true;
    packetraftJoinBox.hidden = false;
  }

  const prepareResult = await window.easySteamApi.prepareBroadcastFile();
  if (!prepareResult?.success) {
    const reason = prepareResult?.error || 'آماده‌سازی فایل Broadcast انجام نشد.';
    validationText.textContent = `خطا در مرحله PacketRaft: ${reason}`;
    validationText.className = 'status-badge error';
    console.error('PacketRaft prepareBroadcastFile failed', prepareResult);
    return;
  }

  packetraftOverlay.hidden = false;
  syncOverlayBlur();

  const packetRaftResult = await window.easySteamApi.openOrFocusPacketRaft();
  if (!packetRaftResult?.success) {
    const reason = packetRaftResult?.error || 'باز کردن PacketRaft انجام نشد.';
    validationText.textContent = `باز شدن PacketRaft ناموفق بود: ${reason}`;
    validationText.className = 'status-badge error';
    console.error('PacketRaft openOrFocus failed', packetRaftResult);
    return;
  }

  if (packetRaftResult.action === 'installer-launched') {
    validationText.textContent = 'PacketRaft نصب نبود؛ نصب‌کننده اجرا شد. نصب را کامل کن و دوباره روی اتصال بزن.';
    validationText.className = 'status-badge running';
    return;
  }

  validationText.textContent = packetRaftResult.action === 'focused'
    ? 'PacketRaft پیدا شد و در جلو پنجره نمایش داده شد.'
    : 'PacketRaft با موفقیت اجرا شد.';
  validationText.className = 'status-badge success';
}

function closePacketRaftModal() {
  packetraftOverlay.hidden = true;
  syncOverlayBlur();
}

function updateGseState(gseExists) {
  if (gseExists) {
    gseState.textContent = 'پوشه GSE Saves پیدا شد';
    gseState.className = 'status-badge success';
  } else {
    gseState.textContent = 'پوشه GSE Saves هنوز ساخته نشده';
    gseState.className = 'status-badge neutral';
  }
}

function renderRecentGames() {
  recentGamesEl.innerHTML = '';

  if (recentGames.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'recent-empty';
    empty.textContent = 'هنوز بازی‌ای اینجا ثبت نشده.';
    recentGamesEl.appendChild(empty);
    return;
  }

  for (const gamePath of recentGames) {
    const btn = document.createElement('button');
    btn.className = 'recent-item';
    btn.textContent = gamePath;
    btn.addEventListener('click', async () => {
      const result = await window.easySteamApi.runRecentGame(gamePath);

      if (!result.success) {
        console.error(result.error);
        return;
      }
    });

    recentGamesEl.appendChild(btn);
  }
}

function refreshProfileSaveState() {
  const hasChanges =
    accountNameInput.value !== userConfig.accountName ||
    steamIdInput.value !== userConfig.accountSteamId;

  saveProfileBtn.disabled = !hasChanges;
  if (hasChanges) {
    profileStatus.textContent = 'تغییرات آماده ذخیره‌سازیه';
    profileStatus.className = 'status-badge running';
  } else {
    profileStatus.textContent = 'فعلاً تغییری ثبت نشده.';
    profileStatus.className = 'status-badge neutral';
  }
}

async function reloadUserConfig() {
  const config = await window.easySteamApi.getUserConfig();
  userConfig = {
    accountName: config.accountName || '',
    accountSteamId: config.accountSteamId || ''
  };

  accountNameInput.value = userConfig.accountName;
  steamIdInput.value = userConfig.accountSteamId;
  refreshProfileSaveState();
}

async function initialize() {
  closeGuideModal();
  closePacketRaftModal();
  resetWorkflowUi();

  const initialState = await window.easySteamApi.getInitialState();
  gsePathText.textContent = `مسیر GSE Saves: ${initialState.gseSaves}`;
  updateGseState(initialState.gseExists);

  recentGames = initialState.recentGames || [];
  renderRecentGames();
  packetraftConnectBtn.disabled = true;

  if (recentGames.length === 0) {
    applyGuidanceGlow(1);
  } else {
    applyGuidanceGlow(3);
  }

  if (initialState.userConfig) {
    userConfig = {
      accountName: initialState.userConfig.accountName || '',
      accountSteamId: initialState.userConfig.accountSteamId || ''
    };
    accountNameInput.value = userConfig.accountName;
    steamIdInput.value = userConfig.accountSteamId;
  }

  refreshProfileSaveState();

  for (const entry of initialState.logs) {
    renderLog(entry);
  }

  window.easySteamApi.onLog((entry) => {
    handleWorkflowLogs(entry);
  });
}

pickFolderBtn.addEventListener('click', async () => {
  if (isBusy) {
    return;
  }

  resetWorkflowUi();
  animateUiReset();
  await window.easySteamApi.clearLogs();

  const result = await window.easySteamApi.selectGameFolder();
  if (result.canceled) {
    selectedFolder = '';
    selectedFolderText.textContent = 'هنوز پوشه‌ای انتخاب نکردی.';
    startBtn.disabled = true;
    return;
  }

  selectedFolder = result.gameFolder;
  selectedFolderText.textContent = `پوشه انتخاب‌شده: ${selectedFolder}`;
  updateValidation(result.evaluation);
});

startBtn.addEventListener('click', async () => {
  if (!selectedFolder || isBusy) {
    return;
  }

  resetSteps();
  setRunning(1);
  setBusyState(true);

  const result = await window.easySteamApi.runWorkflow(selectedFolder);
  setBusyState(false);

  if (!result.success) {
    validationText.textContent = `پچ کامل نشد: ${result.error}`;
    validationText.className = 'status-badge error';
    return;
  }

  setSuccess(1);
  setSuccess(2);
  setSuccess(3);
  setSuccess(4);
  startBtn.disabled = true;
  validationText.textContent = 'عالی! پچ با موفقیت انجام شد و بازی به لیست اخیر اضافه شد.';
  validationText.className = 'status-badge success';

  recentGames = result.recentGames || recentGames;
  renderRecentGames();

  const state = await window.easySteamApi.getInitialState();
  updateGseState(state.gseExists);
  await reloadUserConfig();

  if (isDefaultAccountName(userConfig.accountName)) {
    applyGuidanceGlow(2);
  } else {
    applyGuidanceGlow(3);
  }
});

clearLogBtn.addEventListener('click', async () => {
  clearLogPanel();
  await window.easySteamApi.clearLogs();
});

accountNameInput.addEventListener('input', refreshProfileSaveState);
steamIdInput.addEventListener('input', refreshProfileSaveState);

saveProfileBtn.addEventListener('click', async () => {
  const payload = {
    accountName: accountNameInput.value.trim(),
    accountSteamId: steamIdInput.value.trim()
  };

  const result = await window.easySteamApi.saveUserConfig(payload);
  if (!result.success) {
    profileStatus.textContent = 'ذخیره انجام نشد، دوباره تلاش کن';
    profileStatus.className = 'status-badge error';
    return;
  }

  await reloadUserConfig();
  profileStatus.textContent = 'اطلاعات پروفایل با موفقیت ذخیره شد';
  profileStatus.className = 'status-badge success';

  if (isDefaultAccountName(userConfig.accountName)) {
    applyGuidanceGlow(2);
  } else {
    applyGuidanceGlow(3);
  }
});

hostBtn.addEventListener('click', () => {
  hostBtn.classList.add('selected');
  joinBtn.classList.remove('selected');
  connectionMode = 'host';
  packetraftConnectBtn.disabled = false;
  validationText.textContent = 'حالت میزبان انتخاب شد (به‌زودی فعال می‌شه).';
  validationText.className = 'status-badge neutral';
});

joinBtn.addEventListener('click', () => {
  joinBtn.classList.add('selected');
  hostBtn.classList.remove('selected');
  connectionMode = 'join';
  packetraftConnectBtn.disabled = false;
  validationText.textContent = 'حالت جوین انتخاب شد (به‌زودی فعال می‌شه).';
  validationText.className = 'status-badge neutral';
});

packetraftConnectBtn.addEventListener('click', async () => {
  if (!connectionMode) {
    return;
  }

  await openPacketRaftModal();
});

guideBtn.addEventListener('click', async () => {
  await openGuideModal();
});

if (supportBtn) {
  supportBtn.addEventListener('click', async () => {
    await window.easySteamApi.openGuideExternal('https://reymit.com/bazitory');
  });
}

guideCloseBtn.addEventListener('click', () => {
  closeGuideModal();
});

guideOverlay.addEventListener('click', (event) => {
  if (event.target === guideOverlay) {
    closeGuideModal();
  }
});

packetraftOverlay.addEventListener('click', (event) => {
  if (event.target === packetraftOverlay) {
    closePacketRaftModal();
  }
});

packetraftNextBtn.addEventListener('click', () => {
  if (!packetraftStage1.hidden) {
    setPacketRaftStage(2);
    return;
  }

  closePacketRaftModal();
});

packetraftSaveBtn.addEventListener('click', async () => {
  if (!connectionMode) {
    return;
  }

  let ips = [];

  if (connectionMode === 'join') {
    const singleIp = packetraftJoinIpInput.value.trim();
    if (!isValidIpAddress(singleIp)) {
      setPacketRaftError('آیپی واردشده معتبر نیست.');
      return;
    }

    ips = [singleIp];
  } else {
    const lines = packetraftHostIpsInput.value
      .split(/\r?\n/)
      .map((item) => item.trim())
      .filter((item) => item.length > 0);

    if (lines.length === 0) {
      setPacketRaftError('حداقل یک آیپی وارد کن.');
      return;
    }

    const invalidIp = lines.find((item) => !isValidIpAddress(item));
    if (invalidIp) {
      setPacketRaftError(`این آیپی معتبر نیست: ${invalidIp}`);
      return;
    }

    ips = lines;
  }

  const saveResult = await window.easySteamApi.saveBroadcastIps(ips);
  if (!saveResult?.success) {
    setPacketRaftError('ذخیره اطلاعات انجام نشد. دوباره تلاش کن.');
    return;
  }

  setPacketRaftError('');
  setPacketRaftStage(3);
});

guideContent.addEventListener('click', async (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement)) {
    return;
  }

  const anchor = target.closest('a');
  if (!anchor) {
    return;
  }

  const href = anchor.getAttribute('href') || '';
  if (!href) {
    return;
  }

  event.preventDefault();
  await window.easySteamApi.openGuideExternal(href);
});

window.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') {
    return;
  }

  if (!guideOverlay.hidden) {
    closeGuideModal();
  }

  if (!packetraftOverlay.hidden) {
    closePacketRaftModal();
  }
});

initialize();
