"use strict";

(function () {
  const SELF_VOICE_STORAGE_KEY = "bullet_r2_self_voice";
  const UNIT_STORAGE_KEY = "bullet_r2_unit";
  const PLANS_STORAGE_KEY = "bullet_r2_plans_v1";
  const WIZARD_HELP_STORAGE_KEY = "bullet_r2_wizard_help";

  let savedUnit = "C";
  try {
    const stored = window.localStorage.getItem(UNIT_STORAGE_KEY);
    if (stored === "C" || stored === "F") savedUnit = stored;
  } catch (_err) {
    savedUnit = "C";
  }

  function cToF(c) {
    return (c * 9.0) / 5.0 + 32.0;
  }

  function fToC(f) {
    return (f - 32.0) * (5.0 / 9.0);
  }

  const DEFAULT_PLANS = [
    {
      id: "sample-medium",
      name: "Sample Medium Roast (500g)",
      preheat_c: 200,
      start_power: 10,
      start_fan: 3,
      start_drum: 5,
      auto_apply: true,
      rules: [
        { trigger_c: 150, power: 7, fan: 4, drum: null, note: "Yellowing transition" },
        { trigger_c: 180, power: 5, fan: 6, drum: null, note: "Mid-Maillard ramp" },
        { trigger_c: 196, power: 3, fan: 8, drum: null, note: "First Crack zone" },
      ],
    },
  ];

  const state = {
    unit: savedUnit,
    selfVoiceEnabled: false,
    audioChimesEnabled: true,
    wizardHelpEnabled: true,
    initialAnnounced: false,
    latest: null,
    lastStage: null,
    customAlertTriggered: false,
    autoSpeakTimer: null,
    announceToggle: false,
    audioCtx: null,
    plans: [],
    editingPlan: null,
    wizardIndex: 0,
    armedPlan: null,
    firedRuleIndices: new Set(),
    pendingGuidedRule: null,
    startAppliedForRoast: false,
  };

  const el = {
    liveAnnouncer: document.getElementById("live-announcer"),
    alertAnnouncer: document.getElementById("alert-announcer"),
    modeBadge: document.getElementById("mode-badge"),
    stageLabel: document.getElementById("stage-label"),
    roastTimer: document.getElementById("roast-timer"),
    valBeanTemp: document.getElementById("val-bean-temp"),
    valDrumTemp: document.getElementById("val-drum-temp"),
    valRor: document.getElementById("val-ror"),
    valPower: document.getElementById("val-power"),
    valFan: document.getElementById("val-fan"),
    valDrum: document.getElementById("val-drum"),
    preheatUnitLabel: document.getElementById("preheat-unit-label"),
    btnPrs: document.getElementById("btn-prs"),
    btnOpenPlan: document.getElementById("btn-open-plan"),
    btnOpenSavedPlans: document.getElementById("btn-open-saved-plans"),
    btnOpenSettings: document.getElementById("btn-open-settings"),
    btnSpeakStatus: document.getElementById("btn-speak-status"),
    btnAnnounceBean: document.getElementById("btn-announce-bean"),
    btnAnnounceOuter: document.getElementById("btn-announce-outer"),
    btnUnitToggle: document.getElementById("btn-unit-toggle"),
    btnEmergencyCool: document.getElementById("btn-emergency-cool"),
    activePlanBanner: document.getElementById("active-plan-banner"),
    activePlanSummary: document.getElementById("active-plan-summary"),
    btnApplyGuidedStep: document.getElementById("btn-apply-guided-step"),
    btnDisarmPlan: document.getElementById("btn-disarm-plan"),
    btnPreheatDown: document.getElementById("btn-preheat-down"),
    btnPreheatUp: document.getElementById("btn-preheat-up"),
    inputPreheat: document.getElementById("input-preheat"),
    btnPowerDown: document.getElementById("btn-power-down"),
    btnPowerUp: document.getElementById("btn-power-up"),
    inputPower: document.getElementById("input-power"),
    btnFanDown: document.getElementById("btn-fan-down"),
    btnFanUp: document.getElementById("btn-fan-up"),
    inputFan: document.getElementById("input-fan"),
    btnDrumDown: document.getElementById("btn-drum-down"),
    btnDrumUp: document.getElementById("btn-drum-up"),
    inputDrum: document.getElementById("input-drum"),
    btnDropCool: document.getElementById("btn-drop-cool"),
    milestoneList: document.getElementById("milestone-list"),
    btnSelfVoice: document.getElementById("btn-self-voice"),
    btnAutospeakUp: document.getElementById("btn-autospeak-up"),
    inputAutospeak: document.getElementById("input-autospeak"),
    btnAutospeakDown: document.getElementById("btn-autospeak-down"),
    selectVerbosity: document.getElementById("select-verbosity"),
    btnAudioChimes: document.getElementById("btn-audio-chimes"),
    btnTestChime: document.getElementById("btn-test-chime"),
    btnHelpText: document.getElementById("btn-help-text"),
    inputTempAlert: document.getElementById("input-temp-alert"),
    alertUnitLabel: document.getElementById("alert-unit-label"),
    btnResetSim: document.getElementById("btn-reset-sim"),
    usbStatusText: document.getElementById("usb-status-text"),
    btnUsbConnect: document.getElementById("btn-usb-connect"),
    btnUseSimulator: document.getElementById("btn-use-simulator"),
    btnUsbCheck: document.getElementById("btn-usb-check"),
    lanUrlsList: document.getElementById("lan-urls-list"),
    dialogRoastPlan: document.getElementById("dialog-roast-plan"),
    dialogPlanTitle: document.getElementById("dialog-plan-title"),
    wizardProgress: document.getElementById("wizard-progress"),
    wizardStage: document.getElementById("wizard-stage"),
    dialogSavedPlans: document.getElementById("dialog-saved-plans"),
    selectSavedPlan: document.getElementById("select-saved-plan"),
    savedPlanPreview: document.getElementById("saved-plan-preview"),
    btnArmSavedPlan: document.getElementById("btn-arm-saved-plan"),
    btnLoadPlan: document.getElementById("btn-load-plan"),
    btnDeletePlan: document.getElementById("btn-delete-plan"),
    btnCloseSavedPlans: document.getElementById("btn-close-saved-plans"),
    dialogSettings: document.getElementById("dialog-settings"),
    btnCloseSettingsTop: document.getElementById("btn-close-settings-top"),
    btnCloseSettings: document.getElementById("btn-close-settings"),
  };

  function ensureAudioContext() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!state.audioCtx) {
      state.audioCtx = new AudioCtx();
    }
    if (state.audioCtx.state === "suspended") {
      state.audioCtx.resume().catch(() => {});
    }
    return state.audioCtx;
  }

  document.addEventListener("pointerdown", ensureAudioContext, { passive: true });
  document.addEventListener("keydown", ensureAudioContext, { passive: true });

  function playChime(type) {
    if (!state.audioChimesEnabled) return;
    const ctx = ensureAudioContext();
    if (!ctx) return;

    const schedule = () => {
      const now = ctx.currentTime;
      let notes;
      if (type === "alert") {
        notes = [784, 988, 784, 988];
      } else if (type === "step") {
        notes = [587.33, 783.99];
      } else {
        notes = [523.25, 659.25, 783.99];
      }
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, now + idx * 0.14);
        gain.gain.setValueAtTime(0.25, now + idx * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.22);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.14);
        osc.stop(now + idx * 0.14 + 0.24);
      });
    };

    if (ctx.state === "suspended") {
      ctx.resume().then(schedule).catch(() => {});
    } else {
      schedule();
    }
  }

  function applyUnitUI() {
    const isC = state.unit === "C";
    el.btnUnitToggle.setAttribute("aria-checked", String(isC));
    el.btnUnitToggle.textContent = isC ? "Celsius (°C)" : "Fahrenheit (°F)";
    el.alertUnitLabel.textContent = isC ? "°C" : "°F";
    el.preheatUnitLabel.textContent = isC ? "°C" : "°F";
    el.inputTempAlert.placeholder = isC ? "e.g. 196" : "e.g. 385";
  }

  function applyHelpTextUI() {
    el.btnHelpText.setAttribute("aria-checked", String(state.wizardHelpEnabled));
    el.btnHelpText.textContent = state.wizardHelpEnabled
      ? "Wizard Help Text: On"
      : "Wizard Help Text: Off";
  }

  function applySelfVoiceUI() {
    el.btnSelfVoice.setAttribute("aria-checked", String(state.selfVoiceEnabled));
    el.btnSelfVoice.textContent = state.selfVoiceEnabled
      ? "App Built-In Voice: On"
      : "App Built-In Voice: Off";
  }

  function applyAudioChimesUI() {
    el.btnAudioChimes.setAttribute("aria-checked", String(state.audioChimesEnabled));
    el.btnAudioChimes.textContent = state.audioChimesEnabled
      ? "Audio Chimes: On"
      : "Audio Chimes: Off";
  }

  applyUnitUI();

  try {
    state.selfVoiceEnabled = window.localStorage.getItem(SELF_VOICE_STORAGE_KEY) === "true";
  } catch (_err) {
    state.selfVoiceEnabled = false;
  }

  try {
    state.wizardHelpEnabled = window.localStorage.getItem(WIZARD_HELP_STORAGE_KEY) !== "false";
  } catch (_err) {
    state.wizardHelpEnabled = true;
  }

  applySelfVoiceUI();
  applyAudioChimesUI();
  applyHelpTextUI();

  el.btnHelpText.addEventListener("click", () => {
    state.wizardHelpEnabled = !state.wizardHelpEnabled;
    try {
      window.localStorage.setItem(WIZARD_HELP_STORAGE_KEY, String(state.wizardHelpEnabled));
    } catch (_err) {
      // Ignore storage errors
    }
    applyHelpTextUI();
    deliverMessage(
      state.wizardHelpEnabled
        ? "Plan wizard help text turned on."
        : "Plan wizard help text turned off.",
      false,
      true
    );
  });

  el.btnSelfVoice.addEventListener("click", () => {
    state.selfVoiceEnabled = !state.selfVoiceEnabled;
    try {
      window.localStorage.setItem(SELF_VOICE_STORAGE_KEY, String(state.selfVoiceEnabled));
    } catch (_err) {
      // Ignore storage errors
    }
    applySelfVoiceUI();
    const msg = state.selfVoiceEnabled
      ? "App built-in voice turned on."
      : "App built-in voice turned off. Using screen reader announcements only.";
    announce(msg, false);
    if (state.selfVoiceEnabled) {
      speakNow(msg);
    } else if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  });

  el.btnAudioChimes.addEventListener("click", () => {
    state.audioChimesEnabled = !state.audioChimesEnabled;
    applyAudioChimesUI();
    const msg = state.audioChimesEnabled ? "Audio chimes turned on." : "Audio chimes turned off.";
    if (state.audioChimesEnabled) playChime("ready");
    deliverMessage(msg, false, true);
  });

  el.btnTestChime.addEventListener("click", () => {
    playChime("alert");
    deliverMessage("Test chime played.", false, true);
  });

  function formatTimer(seconds) {
    const total = Math.max(0, Math.floor(seconds || 0));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function formatTemp(c, f) {
    return state.unit === "F" ? `${f.toFixed(1)} °F` : `${c.toFixed(1)} °C`;
  }

  function formatRor(cMin, fMin) {
    return state.unit === "F" ? `${fMin.toFixed(1)} °F/min` : `${cMin.toFixed(1)} °C/min`;
  }

  function announce(text, assertive) {
    const openDialog = document.querySelector("dialog[open]");
    const dialogLive = openDialog ? openDialog.querySelector(".dialog-live-announcer") : null;
    const target = dialogLive || (assertive ? el.alertAnnouncer : el.liveAnnouncer);
    state.announceToggle = !state.announceToggle;
    const payload = state.announceToggle ? text : `${text}\u200B`;
    target.textContent = "";
    window.setTimeout(() => {
      target.textContent = payload;
    }, 60);
  }

  function speakNow(text) {
    if (!("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      window.setTimeout(() => {
        if (window.speechSynthesis.paused) {
          window.speechSynthesis.resume();
        }
        const utter = new SpeechSynthesisUtterance(text);
        utter.rate = 1.0;
        window.speechSynthesis.speak(utter);
      }, 50);
    } catch (_err) {
      // Ignore speech synthesis errors
    }
  }

  function deliverMessage(text, assertive, allowSelfVoice) {
    announce(text, assertive);
    if (allowSelfVoice && state.selfVoiceEnabled) {
      speakNow(text);
    }
  }

  function buildStatusSpeech(d) {
    const bean = state.unit === "F"
      ? `${Math.round(d.bean_temp_f)} degrees Fahrenheit`
      : `${d.bean_temp_c.toFixed(1)} degrees Celsius`;
    const drumTemp = state.unit === "F"
      ? `${Math.round(d.drum_temp_f)} degrees`
      : `${d.drum_temp_c.toFixed(1)} degrees`;
    const ror = state.unit === "F"
      ? `${d.ror_f_per_min.toFixed(1)} degrees per minute`
      : `${d.ror_c_per_min.toFixed(1)} degrees per minute`;

    if (el.selectVerbosity.value === "short") {
      return `${d.stage_label}. Bean ${bean}. Rate of rise ${ror}.`;
    }
    return (
      `${d.stage_label}. Timer ${formatTimer(d.elapsed_seconds)}. ` +
      `Bean temp ${bean}. Outer drum temp ${drumTemp}. Rate of rise ${ror}. ` +
      `Power ${d.power}, Fan ${d.fan}, Drum ${d.drum}.`
    );
  }

  function prsButtonText(stage) {
    if (stage === "OFF") return "Start Roast / Preheat (N)";
    if (stage === "PREHEATING" || stage === "CHARGE_READY") {
      return "Charge Beans & Start Roast (N)";
    }
    if (stage === "ROASTING") return "Drop Beans & Cool (N)";
    return "Stop Cooling (N)";
  }

  function syncSpinbutton(inputEl, val, min, max, valueText) {
    inputEl.setAttribute("aria-valuemin", String(min));
    inputEl.setAttribute("aria-valuemax", String(max));
    inputEl.setAttribute("aria-valuenow", String(val));
    inputEl.setAttribute("aria-valuetext", valueText);
    if (document.activeElement !== inputEl) {
      inputEl.value = String(val);
    }
  }

  // --- Custom Roast Plan Management ---
  function loadPlansFromStorage() {
    try {
      const raw = window.localStorage.getItem(PLANS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          state.plans = parsed;
          return;
        }
      }
    } catch (_err) {
      // Ignore storage errors
    }
    state.plans = JSON.parse(JSON.stringify(DEFAULT_PLANS));
  }

  function savePlansToStorage() {
    try {
      window.localStorage.setItem(PLANS_STORAGE_KEY, JSON.stringify(state.plans));
    } catch (_err) {
      // Ignore storage errors
    }
  }

  function renderSavedPlansSelect() {
    el.selectSavedPlan.innerHTML = "";
    state.plans.forEach((p) => {
      const opt = document.createElement("option");
      opt.value = p.id;
      opt.textContent = p.name;
      el.selectSavedPlan.appendChild(opt);
    });
    if (state.editingPlan) {
      el.selectSavedPlan.value = state.editingPlan.id;
    }
  }

  function describeRuleSettings(rule) {
    const tText = state.unit === "F"
      ? `${Math.round(cToF(rule.trigger_c))} degrees Fahrenheit`
      : `${Math.round(rule.trigger_c)} degrees Celsius`;
    const parts = [];
    if (rule.power !== null && rule.power !== undefined) parts.push(`Power ${rule.power}`);
    if (rule.fan !== null && rule.fan !== undefined) parts.push(`Fan ${rule.fan}`);
    if (rule.drum !== null && rule.drum !== undefined) parts.push(`Drum ${rule.drum}`);
    const actionText = parts.length > 0 ? parts.join(", ") : "Announce only";
    return `At ${tText}, ${actionText}`;
  }

  function describeRule(rule) {
    const tText = state.unit === "F"
      ? `${Math.round(cToF(rule.trigger_c))} °F`
      : `${Math.round(rule.trigger_c)} °C`;
    const parts = [];
    if (rule.power !== null && rule.power !== undefined) parts.push(`Power P${rule.power}`);
    if (rule.fan !== null && rule.fan !== undefined) parts.push(`Fan F${rule.fan}`);
    if (rule.drum !== null && rule.drum !== undefined) parts.push(`Drum D${rule.drum}`);
    const actionText = parts.length > 0 ? parts.join(", ") : "Announce only";
    return `At ${tText}: ${actionText}${rule.note ? ` (${rule.note})` : ""}`;
  }

  function makeField(labelText, inputId, value, helpText, opts) {
    const options = opts || {};
    const wrap = document.createElement("div");
    wrap.className = "setting-field";
    const h = document.createElement("h3");
    h.id = `${inputId}-label`;
    h.textContent = labelText;
    const inp = document.createElement("input");
    inp.type = "text";
    if (options.numeric) {
      inp.setAttribute("inputmode", "numeric");
      inp.setAttribute("role", "spinbutton");
      if (options.min !== undefined) inp.setAttribute("aria-valuemin", String(options.min));
      if (options.max !== undefined) inp.setAttribute("aria-valuemax", String(options.max));
    }
    inp.id = inputId;
    inp.value = value === null || value === undefined ? "" : String(value);
    inp.setAttribute("aria-labelledby", h.id);

    const updateAriaVal = (valStr) => {
      if (!options.numeric) return;
      const num = parseFloat(valStr);
      if (Number.isNaN(num)) {
        inp.setAttribute("aria-valuenow", "");
        inp.setAttribute("aria-valuetext", "blank");
      } else {
        inp.setAttribute("aria-valuenow", String(Math.round(num)));
        inp.setAttribute("aria-valuetext", String(Math.round(num)));
      }
    };
    updateAriaVal(inp.value);

    // Select full text on focus so typing a new number replaces the old one cleanly
    inp.addEventListener("focus", () => {
      window.setTimeout(() => {
        try {
          inp.select();
        } catch (_err) {
          // Ignore selection errors
        }
      }, 0);
    });

    if (options.numeric) {
      const applyNumericVal = (nextNum, prefixMsg) => {
        let clamped = Math.round(nextNum);
        if (options.min !== undefined && clamped < options.min) {
          clamped = options.min;
          prefixMsg = `Minimum is ${options.min}.`;
        }
        if (options.max !== undefined && clamped > options.max) {
          clamped = options.max;
          prefixMsg = `Maximum is ${options.max}.`;
        }
        inp.value = String(clamped);
        updateAriaVal(inp.value);
        try {
          inp.select();
        } catch (_err) {
          // Ignore
        }
        announce(prefixMsg ? `${prefixMsg} ${clamped}` : String(clamped), false);
      };

      inp.addEventListener("keydown", (e) => {
        if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          e.preventDefault();
          const step = options.step || 1;
          const cur = parseFloat(inp.value);
          const base = Number.isNaN(cur) ? (options.min || 0) : cur;
          const next = base + (e.key === "ArrowUp" ? step : -step);
          applyNumericVal(next, "");
        } else if (e.key === "Home" && options.min !== undefined) {
          e.preventDefault();
          applyNumericVal(options.min, "");
        } else if (e.key === "End" && options.max !== undefined) {
          e.preventDefault();
          applyNumericVal(options.max, "");
        }
      });

      inp.addEventListener("change", () => {
        const txt = inp.value.trim();
        if (txt === "") {
          updateAriaVal("");
          return;
        }
        const parsed = parseFloat(txt);
        if (!Number.isNaN(parsed)) {
          applyNumericVal(parsed, "");
        }
      });
    }

    wrap.appendChild(h);
    wrap.appendChild(inp);
    if (state.wizardHelpEnabled && helpText) {
      const p = document.createElement("p");
      p.id = `${inputId}-help`;
      p.className = "field-help";
      p.textContent = helpText;
      inp.setAttribute("aria-describedby", p.id);
      wrap.appendChild(p);
    }
    return { wrap, inp };
  }

  function renderWizardStep(isInitialOpen) {
    const plan = state.editingPlan;
    if (!plan) return;
    plan.rules.sort((a, b) => a.trigger_c - b.trigger_c);
    // 0: Run Mode + Preheat & Starting Settings, 1..rules.length: Temp Steps, rules.length+1: Review & Arm
    const totalSteps = 2 + plan.rules.length;
    state.wizardIndex = Math.max(0, Math.min(totalSteps - 1, state.wizardIndex));
    const idx = state.wizardIndex;
    const unitLabel = state.unit === "F" ? "°F" : "°C";
    const unitWords = state.unit === "F" ? "degrees Fahrenheit" : "degrees Celsius";

    el.wizardProgress.textContent = `Step ${idx + 1} of ${totalSteps}`;
    if (idx === 0) {
      el.dialogPlanTitle.textContent = "Step 1: Customize Your Roast Plan";
      el.wizardStage.innerHTML = "";
      const preVal = state.unit === "F" ? Math.round(cToF(plan.preheat_c)) : Math.round(plan.preheat_c);
      const preMin = state.unit === "F" ? 300 : 150;
      const preMax = state.unit === "F" ? 480 : 250;
      const preheatDescText =
        `Preheat set to ${preVal} ${unitWords}, Power ${plan.start_power}, Fan ${plan.start_fan}, Drum ${plan.start_drum}. ` +
        "Press Space to move to the next step, or Tab to change.";

      const modeSwitch = document.createElement("button");
      modeSwitch.type = "button";
      modeSwitch.className = "btn btn-secondary btn-large";
      modeSwitch.setAttribute("role", "switch");
      modeSwitch.setAttribute("aria-checked", String(Boolean(plan.auto_apply)));
      modeSwitch.textContent = plan.auto_apply
        ? "Run Plan Automatically: On"
        : "Run Plan Automatically: Off (Prompt Before Each Step)";
      modeSwitch.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        plan.auto_apply = !plan.auto_apply;
        modeSwitch.setAttribute("aria-checked", String(Boolean(plan.auto_apply)));
        modeSwitch.textContent = plan.auto_apply
          ? "Run Plan Automatically: On"
          : "Run Plan Automatically: Off (Prompt Before Each Step)";
        deliverMessage(
          plan.auto_apply
            ? "Run Plan Automatically is On. Press Space to be prompted at each step, or Tab to move through the roast phases."
            : "Run Plan Automatically is Off. Press Space to run automatically, or Tab to move through the roast phases.",
          false,
          true
        );
      });

      const keepDesc = document.createElement("span");
      keepDesc.id = "wiz-keep-desc";
      keepDesc.className = "sr-only";
      keepDesc.textContent = preheatDescText;

      const keepBtn = document.createElement("button");
      keepBtn.type = "button";
      keepBtn.className = "btn btn-primary btn-large";
      keepBtn.style.marginTop = "0.75rem";
      keepBtn.textContent = "Keep Preheat & Move to Next Step";
      keepBtn.setAttribute("aria-describedby", "wiz-keep-desc");

      const grid = document.createElement("div");
      grid.className = "dialog-grid";
      grid.style.marginTop = "1rem";
      const fPre = makeField(
        `Preheat Target (${preMin} to ${preMax} ${unitLabel})`,
        "wiz-preheat",
        preVal,
        `Range ${preMin} to ${preMax}. Type a number or use Up/Down arrows by 5 degrees.`,
        {
          numeric: true,
          step: 5,
          min: preMin,
          max: preMax,
        }
      );
      const fPow = makeField("Starting Power (0 to 14)", "wiz-power", plan.start_power, "Use Up/Down arrows, Home/End, or type 0 to 14.", { numeric: true, step: 1, min: 0, max: 14 });
      const fFan = makeField("Starting Fan (1 to 12)", "wiz-fan", plan.start_fan, "Use Up/Down arrows, Home/End, or type 1 to 12.", { numeric: true, step: 1, min: 1, max: 12 });
      const fDru = makeField("Starting Drum Speed (1 to 9)", "wiz-drum", plan.start_drum, "Use Up/Down arrows, Home/End, or type 1 to 9.", { numeric: true, step: 1, min: 1, max: 9 });
      grid.appendChild(fPre.wrap);
      grid.appendChild(fPow.wrap);
      grid.appendChild(fFan.wrap);
      grid.appendChild(fDru.wrap);

      const savePhase1 = () => {
        const rawPre = parseFloat(fPre.inp.value);
        if (!Number.isNaN(rawPre)) {
          plan.preheat_c = Math.max(150, Math.min(250, state.unit === "F" ? fToC(rawPre) : rawPre));
        }
        const sp = parseInt(fPow.inp.value, 10);
        if (!Number.isNaN(sp)) plan.start_power = Math.max(0, Math.min(14, sp));
        const sf = parseInt(fFan.inp.value, 10);
        if (!Number.isNaN(sf)) plan.start_fan = Math.max(1, Math.min(12, sf));
        const sd = parseInt(fDru.inp.value, 10);
        if (!Number.isNaN(sd)) plan.start_drum = Math.max(1, Math.min(9, sd));
      };

      keepBtn.addEventListener("click", () => {
        savePhase1();
        state.wizardIndex = 1;
        renderWizardStep(false);
      });

      const actions = document.createElement("div");
      actions.className = "wizard-actions";
      const saveNextBtn = document.createElement("button");
      saveNextBtn.type = "button";
      saveNextBtn.className = "btn btn-primary";
      saveNextBtn.textContent = "Save Preheat & Move to Next Step";
      saveNextBtn.addEventListener("click", () => {
        savePhase1();
        state.wizardIndex = 1;
        renderWizardStep(false);
      });
      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "btn btn-secondary";
      closeBtn.textContent = "Close";
      closeBtn.addEventListener("click", closePlanWizard);
      actions.appendChild(saveNextBtn);
      actions.appendChild(closeBtn);

      el.wizardStage.appendChild(modeSwitch);
      el.wizardStage.appendChild(keepDesc);
      el.wizardStage.appendChild(keepBtn);
      el.wizardStage.appendChild(grid);
      el.wizardStage.appendChild(actions);
      focusTarget = modeSwitch;
      announceLine = plan.auto_apply
        ? "Run Plan Automatically is On. Press Space to be prompted at each step, or Tab to move through the roast phases."
        : "Run Plan Automatically is Off. Press Space to run automatically, or Tab to move through the roast phases.";
    } else if (idx >= 1 && idx < totalSteps - 1) {
      const ruleIdx = idx - 1;
      const rule = plan.rules[ruleIdx];
      const trigVal = state.unit === "F" ? Math.round(cToF(rule.trigger_c)) : Math.round(rule.trigger_c);
      const trigMin = state.unit === "F" ? 210 : 100;
      const trigMax = state.unit === "F" ? 455 : 235;
      const stepTitle = rule.note || `Temperature Step ${ruleIdx + 1}`;
      const stepSettingsText = describeRuleSettings(rule);

      el.dialogPlanTitle.textContent = `Step ${idx + 1}: ${stepTitle}`;
      el.wizardStage.innerHTML = "";

      const keepDesc = document.createElement("span");
      keepDesc.id = "wiz-step-desc";
      keepDesc.className = "sr-only";
      keepDesc.textContent = `${stepSettingsText}. Press Space to move to the next step, or Tab to change.`;

      const keepBtn = document.createElement("button");
      keepBtn.type = "button";
      keepBtn.className = "btn btn-primary btn-large";
      keepBtn.textContent = `Keep ${stepTitle} & Move to Next Step`;
      keepBtn.setAttribute("aria-describedby", "wiz-step-desc");

      const grid = document.createElement("div");
      grid.className = "dialog-grid";
      grid.style.marginTop = "1rem";
      const fTrig = makeField(
        `When Bean Temp Reaches (${trigMin} to ${trigMax} ${unitLabel})`,
        "wiz-trig",
        trigVal,
        `Range ${trigMin} to ${trigMax}. Type or use Up/Down arrows by 5 degrees.`,
        {
          numeric: true,
          step: 5,
          min: trigMin,
          max: trigMax,
        }
      );
      const fPow = makeField("Set Power (0 to 14, blank = keep)", "wiz-rpower", rule.power, "Use Up/Down arrows, type 0 to 14, or Delete for blank.", { numeric: true, step: 1, min: 0, max: 14 });
      const fFan = makeField("Set Fan (1 to 12, blank = keep)", "wiz-rfan", rule.fan, "Use Up/Down arrows, type 1 to 12, or Delete for blank.", { numeric: true, step: 1, min: 1, max: 12 });
      const fDru = makeField("Set Drum (1 to 9, blank = keep)", "wiz-rdrum", rule.drum, "Use Up/Down arrows, type 1 to 9, or Delete for blank.", { numeric: true, step: 1, min: 1, max: 9 });
      const fNote = makeField("Phase Name / Spoken Note", "wiz-rnote", rule.note, "Spoken announcement when this step triggers.", { numeric: false });
      grid.appendChild(fTrig.wrap);
      grid.appendChild(fPow.wrap);
      grid.appendChild(fFan.wrap);
      grid.appendChild(fDru.wrap);
      grid.appendChild(fNote.wrap);

      const saveRuleEdits = () => {
        const rawT = parseFloat(fTrig.inp.value);
        if (!Number.isNaN(rawT)) {
          rule.trigger_c = Number((state.unit === "F" ? fToC(rawT) : rawT).toFixed(1));
        }
        const pTxt = fPow.inp.value.trim();
        rule.power = pTxt === "" ? null : Math.max(0, Math.min(14, parseInt(pTxt, 10) || 0));
        const fTxt = fFan.inp.value.trim();
        rule.fan = fTxt === "" ? null : Math.max(1, Math.min(12, parseInt(fTxt, 10) || 1));
        const dTxt = fDru.inp.value.trim();
        rule.drum = dTxt === "" ? null : Math.max(1, Math.min(9, parseInt(dTxt, 10) || 1));
        rule.note = fNote.inp.value.trim();
      };

      keepBtn.addEventListener("click", () => {
        saveRuleEdits();
        state.wizardIndex = idx + 1;
        renderWizardStep(false);
      });

      const actions = document.createElement("div");
      actions.className = "wizard-actions";
      const saveNextBtn = document.createElement("button");
      saveNextBtn.type = "button";
      saveNextBtn.className = "btn btn-primary";
      saveNextBtn.textContent = "Save Step & Move to Next Step";
      saveNextBtn.addEventListener("click", () => {
        saveRuleEdits();
        state.wizardIndex = idx + 1;
        renderWizardStep(false);
      });
      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "btn btn-secondary";
      removeBtn.textContent = "Remove This Step";
      removeBtn.addEventListener("click", () => {
        plan.rules.splice(ruleIdx, 1);
        renderWizardStep(false);
        announce("Removed step from plan.", false);
      });
      const backBtn = document.createElement("button");
      backBtn.type = "button";
      backBtn.id = "btn-wiz-back";
      backBtn.className = "btn btn-secondary";
      backBtn.textContent = "Back (Alt+B)";
      backBtn.setAttribute("accesskey", "b");
      backBtn.addEventListener("click", () => {
        saveRuleEdits();
        state.wizardIndex = idx - 1;
        renderWizardStep(false);
      });
      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "btn btn-secondary";
      closeBtn.textContent = "Close";
      closeBtn.addEventListener("click", closePlanWizard);
      actions.appendChild(saveNextBtn);
      actions.appendChild(removeBtn);
      actions.appendChild(backBtn);
      actions.appendChild(closeBtn);

      el.wizardStage.appendChild(keepDesc);
      el.wizardStage.appendChild(keepBtn);
      el.wizardStage.appendChild(grid);
      el.wizardStage.appendChild(actions);
      focusTarget = keepBtn;
      announceLine =
        `Step ${idx + 1}, ${stepTitle}. ${stepSettingsText}. ` +
        (state.wizardHelpEnabled ? "Press Space to move to the next step, or Tab to change." : "");
    } else {
      const preVal = state.unit === "F" ? Math.round(cToF(plan.preheat_c)) : Math.round(plan.preheat_c);
      const modeWords = plan.auto_apply ? "Run Automatically On" : "Prompt Before Each Step";
      el.dialogPlanTitle.textContent = `Step ${totalSteps}: Name, Save, or Arm Plan`;
      el.wizardStage.innerHTML = "";

      const fName = makeField("Plan Name", "wiz-plan-name", plan.name, "Name used when saving this plan.", { numeric: false });

      const syncName = () => {
        plan.name = (fName.inp.value || "My Custom Roast").trim();
      };

      const actions = document.createElement("div");
      actions.className = "wizard-actions";

      const addStepBtn = document.createElement("button");
      addStepBtn.type = "button";
      addStepBtn.className = "btn btn-secondary";
      addStepBtn.textContent = "Add Another Temperature Step";
      addStepBtn.addEventListener("click", () => {
        syncName();
        const lastC = plan.rules.length > 0 ? plan.rules[plan.rules.length - 1].trigger_c : 150;
        const nextC = Math.min(235, lastC + 10);
        plan.rules.push({ trigger_c: nextC, power: null, fan: null, drum: null, note: "Custom Step" });
        state.wizardIndex = 1 + plan.rules.length - 1;
        renderWizardStep(false);
      });

      const saveBtn = document.createElement("button");
      saveBtn.type = "button";
      saveBtn.className = "btn btn-secondary";
      saveBtn.textContent = "Save Plan to Saved Roast Plans";
      saveBtn.addEventListener("click", () => {
        syncName();
        const existingIdx = state.plans.findIndex((p) => p.name.toLowerCase() === plan.name.toLowerCase());
        if (existingIdx >= 0) {
          plan.id = state.plans[existingIdx].id;
          state.plans[existingIdx] = JSON.parse(JSON.stringify(plan));
        } else {
          plan.id = `plan-${Date.now()}`;
          state.plans.push(JSON.parse(JSON.stringify(plan)));
        }
        savePlansToStorage();
        renderSavedPlansSelect();
        renderSavedPlanPreview();
        closeToStartRoast();
        deliverMessage(`Saved roast plan ${plan.name}.`, false, true);
      });

      const armDesc = document.createElement("span");
      armDesc.id = "wiz-arm-desc";
      armDesc.className = "sr-only";
      armDesc.textContent = `${plan.name}, ${modeWords}, Preheat ${preVal} ${unitWords}, ${plan.rules.length} steps.`;

      const armBtn = document.createElement("button");
      armBtn.type = "button";
      armBtn.id = "btn-wiz-arm-plan";
      armBtn.className = "btn btn-primary btn-large";
      armBtn.textContent = "Arm Plan & Start Using It (Alt+A)";
      armBtn.setAttribute("accesskey", "a");
      armBtn.setAttribute("aria-describedby", "wiz-arm-desc");
      armBtn.addEventListener("click", async () => {
        syncName();
        state.armedPlan = JSON.parse(JSON.stringify(plan));
        state.firedRuleIndices = new Set();
        state.pendingGuidedRule = null;
        state.startAppliedForRoast = false;
        await sendControl("set_preheat", state.armedPlan.preheat_c, false);
        updateArmedPlanBanner();
        closeToStartRoast();
        playChime("ready");
        deliverMessage(
          `Armed roast plan ${state.armedPlan.name}. Ready at Start Roast.`,
          false,
          true
        );
      });

      const backBtn = document.createElement("button");
      backBtn.type = "button";
      backBtn.id = "btn-wiz-back";
      backBtn.className = "btn btn-secondary";
      backBtn.textContent = "Back (Alt+B)";
      backBtn.setAttribute("accesskey", "b");
      backBtn.addEventListener("click", () => {
        syncName();
        state.wizardIndex = totalSteps - 2;
        renderWizardStep(false);
      });

      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "btn btn-secondary";
      closeBtn.textContent = "Close";
      closeBtn.addEventListener("click", closePlanWizard);

      actions.appendChild(addStepBtn);
      actions.appendChild(saveBtn);
      actions.appendChild(armBtn);
      actions.appendChild(backBtn);
      actions.appendChild(closeBtn);

      el.wizardStage.appendChild(fName.wrap);
      el.wizardStage.appendChild(armDesc);
      el.wizardStage.appendChild(actions);
      focusTarget = fName.inp;
      announceLine =
        `Final step. Plan Name, ${plan.name}. ${modeWords}, Preheat ${preVal} ${unitWords}, ${plan.rules.length} steps. ` +
        (state.wizardHelpEnabled ? "Edit the name or Tab to Add Step, Save Plan, or press Alt+A to Arm Plan." : "");
    }

    if (focusTarget) {
      window.setTimeout(() => {
        focusTarget.focus();
      }, 50);
    }
    if (announceLine) {
      window.setTimeout(() => {
        deliverMessage(announceLine, false, true);
      }, isInitialOpen ? 200 : 80);
    }
  }

  function updateArmedPlanBanner() {
    if (!state.armedPlan) {
      el.activePlanBanner.hidden = true;
      el.btnApplyGuidedStep.hidden = true;
      return;
    }
    el.activePlanBanner.hidden = false;
    const modeText = state.armedPlan.auto_apply ? "Auto-Apply" : "Guided";
    const nextIdx = state.armedPlan.rules.findIndex((_, i) => !state.firedRuleIndices.has(i));
    const nextText = nextIdx >= 0
      ? `Next: ${describeRule(state.armedPlan.rules[nextIdx])}`
      : "All planned temperature steps completed.";
    el.activePlanSummary.textContent = `Armed Plan (${modeText}): ${state.armedPlan.name} — ${nextText}`;
    el.btnApplyGuidedStep.hidden = !state.pendingGuidedRule;
  }

  async function applyRuleSettings(rule) {
    if (rule.power !== null && rule.power !== undefined) {
      await sendControl("set_power", rule.power, false);
    }
    if (rule.fan !== null && rule.fan !== undefined) {
      await sendControl("set_fan", rule.fan, false);
    }
    if (rule.drum !== null && rule.drum !== undefined) {
      await sendControl("set_drum", rule.drum, false);
    }
  }

  async function evaluateArmedPlan(d) {
    const plan = state.armedPlan;
    if (!plan) return;

    if (d.stage === "ROASTING" && !state.startAppliedForRoast) {
      state.startAppliedForRoast = true;
      await sendControl("set_power", plan.start_power, false);
      await sendControl("set_fan", plan.start_fan, false);
      await sendControl("set_drum", plan.start_drum, false);
      playChime("step");
      deliverMessage(
        `Applied starting plan settings: Power ${plan.start_power}, Fan ${plan.start_fan}, Drum ${plan.start_drum}.`,
        false,
        true
      );
    }

    if (d.stage !== "ROASTING") return;

    // Turning-point guard: wait at least 60s into roast and require positive RoR
    if (d.elapsed_seconds < 60 || d.ror_c_per_min <= 0) return;

    for (let i = 0; i < plan.rules.length; i += 1) {
      if (state.firedRuleIndices.has(i)) continue;
      const rule = plan.rules[i];
      if (d.bean_temp_c >= rule.trigger_c) {
        state.firedRuleIndices.add(i);
        const desc = describeRule(rule);
        if (plan.auto_apply) {
          await applyRuleSettings(rule);
          playChime("step");
          deliverMessage(`Roast plan step applied. ${desc}`, true, true);
        } else {
          state.pendingGuidedRule = rule;
          playChime("step");
          deliverMessage(`Recommended roast step: ${desc}. Press Apply Recommended Step to run.`, true, true);
        }
        updateArmedPlanBanner();
        break;
      }
    }
  }

  function renderSavedPlanPreview() {
    const found = state.plans.find((p) => p.id === el.selectSavedPlan.value);
    if (!found) {
      el.savedPlanPreview.textContent = "";
      return;
    }
    const preText = state.unit === "F"
      ? `${Math.round(cToF(found.preheat_c))} °F`
      : `${Math.round(found.preheat_c)} °C`;
    const modeText = found.auto_apply ? "Run Automatically: On" : "Run Automatically: Off (Prompt Before Each Step)";
    el.savedPlanPreview.textContent =
      `Preheat ${preText}, Start Power P${found.start_power}, Fan F${found.start_fan}, Drum D${found.start_drum}, ` +
      `${found.rules.length} temperature step(s). ${modeText}.`;
  }

  loadPlansFromStorage();
  state.editingPlan = JSON.parse(JSON.stringify(state.plans[0]));
  renderSavedPlansSelect();
  renderSavedPlanPreview();

  el.btnOpenPlan.addEventListener("click", () => {
    state.wizardIndex = 0;
    renderWizardStep(true);
    el.dialogRoastPlan.showModal();
  });

  el.btnOpenSavedPlans.addEventListener("click", () => {
    renderSavedPlansSelect();
    renderSavedPlanPreview();
    el.dialogSavedPlans.showModal();
    el.selectSavedPlan.focus();
  });

  function closeSavedPlansDialog() {
    el.dialogSavedPlans.close();
    el.btnOpenSavedPlans.focus();
  }
  el.btnCloseSavedPlans.addEventListener("click", closeSavedPlansDialog);
  el.selectSavedPlan.addEventListener("change", renderSavedPlanPreview);

  el.btnArmSavedPlan.addEventListener("click", async () => {
    const found = state.plans.find((p) => p.id === el.selectSavedPlan.value);
    if (!found) return;
    state.armedPlan = JSON.parse(JSON.stringify(found));
    state.firedRuleIndices = new Set();
    state.pendingGuidedRule = null;
    state.startAppliedForRoast = false;
    await sendControl("set_preheat", state.armedPlan.preheat_c, false);
    updateArmedPlanBanner();
    closeSavedPlansDialog();
    playChime("ready");
    deliverMessage(
      `Armed roast plan ${state.armedPlan.name}. Preheat target updated.`,
      false,
      true
    );
  });

  el.btnLoadPlan.addEventListener("click", () => {
    const found = state.plans.find((p) => p.id === el.selectSavedPlan.value);
    if (!found) return;
    state.editingPlan = JSON.parse(JSON.stringify(found));
    state.wizardIndex = 0;
    el.dialogSavedPlans.close();
    renderWizardStep(true);
    el.dialogRoastPlan.showModal();
  });

  el.btnDeletePlan.addEventListener("click", () => {
    if (state.plans.length <= 1) {
      announce("At least one saved plan must remain.", false);
      return;
    }
    const id = el.selectSavedPlan.value;
    state.plans = state.plans.filter((p) => p.id !== id);
    savePlansToStorage();
    state.editingPlan = JSON.parse(JSON.stringify(state.plans[0]));
    renderSavedPlansSelect();
    renderSavedPlanPreview();
    announce("Deleted selected roast plan.", false);
  });

  el.btnApplyGuidedStep.addEventListener("click", async () => {
    if (!state.pendingGuidedRule) return;
    const rule = state.pendingGuidedRule;
    state.pendingGuidedRule = null;
    await applyRuleSettings(rule);
    updateArmedPlanBanner();
    deliverMessage(`Applied step: ${describeRule(rule)}`, false, true);
  });

  el.btnDisarmPlan.addEventListener("click", () => {
    state.armedPlan = null;
    state.firedRuleIndices = new Set();
    state.pendingGuidedRule = null;
    state.startAppliedForRoast = false;
    updateArmedPlanBanner();
    deliverMessage("Roast plan disarmed.", false, true);
  });

  // --- Settings Dialog ---
  el.btnOpenSettings.addEventListener("click", () => {
    el.dialogSettings.showModal();
  });

  function closeSettingsDialog() {
    el.dialogSettings.close();
    el.btnOpenSettings.focus();
  }
  el.btnCloseSettingsTop.addEventListener("click", closeSettingsDialog);
  el.btnCloseSettings.addEventListener("click", closeSettingsDialog);

  function renderState(d) {
    state.latest = d;
    const isUsb = d.mode === "usb";
    const modelLabel = d.model || "Bullet R2";
    el.modeBadge.textContent = isUsb ? `USB: ${modelLabel}` : "Simulator Mode";
    if (el.usbStatusText) {
      el.usbStatusText.textContent = isUsb
        ? `Connected via USB to ${modelLabel}.`
        : "Currently using Simulator Mode.";
    }
    el.stageLabel.textContent = d.stage_label;
    el.roastTimer.textContent = formatTimer(d.elapsed_seconds);

    el.valBeanTemp.textContent = formatTemp(d.bean_temp_c, d.bean_temp_f);
    el.valDrumTemp.textContent = formatTemp(d.drum_temp_c, d.drum_temp_f);
    el.valRor.textContent = formatRor(d.ror_c_per_min, d.ror_f_per_min);

    el.valPower.textContent = `P${d.power}`;
    el.valFan.textContent = `F${d.fan}`;
    el.valDrum.textContent = `D${d.drum}`;

    syncSpinbutton(el.inputPower, d.power, 0, 14, `Power ${d.power}`);
    syncSpinbutton(el.inputFan, d.fan, 1, 12, `Fan ${d.fan}`);
    syncSpinbutton(el.inputDrum, d.drum, 1, 9, `Drum ${d.drum}`);

    if (state.unit === "F") {
      const preF = Math.round(d.preheat_target_f);
      syncSpinbutton(el.inputPreheat, preF, 302, 482, `${preF} degrees Fahrenheit`);
    } else {
      const preC = Math.round(d.preheat_target_c);
      syncSpinbutton(el.inputPreheat, preC, 150, 250, `${preC} degrees Celsius`);
    }

    el.btnPrs.textContent = prsButtonText(d.stage);

    if (d.milestones && d.milestones.length > 0) {
      el.milestoneList.innerHTML = "";
      d.milestones.forEach((m) => {
        const li = document.createElement("li");
        const temp = formatTemp(m.bean_temp_c, m.bean_temp_f);
        li.textContent = `${formatTimer(m.elapsed_seconds)} — ${m.name} (Bean ${temp})`;
        el.milestoneList.appendChild(li);
      });
    } else {
      el.milestoneList.innerHTML = "<li>No milestones recorded yet.</li>";
    }

    if (state.lastStage && state.lastStage !== d.stage && d.stage === "CHARGE_READY") {
      const msg = "Preheat target reached. Roaster is ready to charge beans.";
      playChime("ready");
      deliverMessage(msg, true, true);
    }
    state.lastStage = d.stage;

    evaluateArmedPlan(d);

    const threshold = parseFloat(el.inputTempAlert.value);
    if (!Number.isNaN(threshold) && d.stage === "ROASTING") {
      const current = state.unit === "F" ? d.bean_temp_f : d.bean_temp_c;
      if (current >= threshold && !state.customAlertTriggered) {
        state.customAlertTriggered = true;
        const msg = state.unit === "F"
          ? `Bean temperature alert reached: ${Math.round(current)} degrees Fahrenheit.`
          : `Bean temperature alert reached: ${current.toFixed(1)} degrees Celsius.`;
        playChime("alert");
        deliverMessage(msg, true, true);
      } else if (current < threshold - 5) {
        state.customAlertTriggered = false;
      }
    }
  }

  async function fetchState() {
    try {
      const res = await fetch("/api/state", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      renderState(data);
      if (!state.initialAnnounced) {
        state.initialAnnounced = true;
        const intro = data.mode === "usb"
          ? `Bullet R2 Accessible. Connected to ${data.model || "Bullet R2"} over USB. Start Roast using standard defaults. Press Space to start, or Tab to customize your roast plan.`
          : "Bullet R2 Accessible. Running in Simulator Mode. Plug in roaster to roast live. Start Roast using standard defaults. Press Space to start, or Tab to customize your roast plan.";
        window.setTimeout(() => {
          announce(intro, false);
        }, 250);
      }
    } catch (_err) {
      // Ignore transient poll errors
    }
  }

  function formatServerMessage(action, d, fallbackMsg) {
    if (!d) return fallbackMsg;
    if (action === "set_preheat") {
      return state.unit === "F"
        ? `Preheat target set to ${Math.round(d.preheat_target_f)} degrees Fahrenheit.`
        : `Preheat target set to ${Math.round(d.preheat_target_c)} degrees Celsius.`;
    }
    if (action === "mark_event" && d.milestones && d.milestones.length > 0) {
      const last = d.milestones[d.milestones.length - 1];
      const mins = Math.floor(last.elapsed_seconds / 60);
      const secs = Math.floor(last.elapsed_seconds % 60);
      const tempText = state.unit === "F"
        ? `${Math.round(last.bean_temp_f)} degrees Fahrenheit`
        : `${last.bean_temp_c.toFixed(1)} degrees Celsius`;
      return `Marked ${last.name} at ${mins} minutes ${secs} seconds, Bean Temp ${tempText}.`;
    }
    if (action === "prs" && d.stage === "PREHEATING") {
      return state.unit === "F"
        ? `Preheating started toward ${Math.round(d.preheat_target_f)} degrees Fahrenheit.`
        : `Preheating started toward ${Math.round(d.preheat_target_c)} degrees Celsius.`;
    }
    return fallbackMsg;
  }

  async function sendControl(action, value, alsoSpeak) {
    try {
      const res = await fetch("/api/control", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, value }),
      });
      const data = await res.json();
      if (!res.ok) {
        announce(data.error || "Control command failed.", true);
        return;
      }
      renderState(data.state);
      const msg = formatServerMessage(action, data.state, data.message);
      if (msg) {
        deliverMessage(msg, false, alsoSpeak);
      }
    } catch (_err) {
      announce("Could not reach the Bullet R2 server.", true);
    }
  }

  async function fetchLanInfo() {
    try {
      const res = await fetch("/api/info");
      if (!res.ok) return;
      const info = await res.json();
      el.lanUrlsList.innerHTML = "";
      const urls = info.lan_urls && info.lan_urls.length > 0 ? info.lan_urls : [info.local_url];
      urls.forEach((u) => {
        const li = document.createElement("li");
        li.textContent = u;
        el.lanUrlsList.appendChild(li);
      });
    } catch (_err) {
      el.lanUrlsList.innerHTML = "<li>Unavailable</li>";
    }
  }

  function wireSpinbutton(inputEl, onCommit, onStepUp, onStepDown) {
    inputEl.addEventListener("change", () => {
      const val = parseFloat(inputEl.value);
      if (!Number.isNaN(val)) {
        onCommit(val);
      }
    });
    inputEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        const val = parseFloat(inputEl.value);
        if (!Number.isNaN(val)) {
          onCommit(val);
        }
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        onStepUp();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        onStepDown();
      }
    });
  }

  el.btnSpeakStatus.addEventListener("click", () => {
    if (!state.latest) return;
    deliverMessage(buildStatusSpeech(state.latest), false, true);
  });

  el.btnAnnounceBean.addEventListener("click", () => {
    if (!state.latest) return;
    const msg = state.unit === "F"
      ? `Bean temp ${Math.round(state.latest.bean_temp_f)} degrees Fahrenheit.`
      : `Bean temp ${state.latest.bean_temp_c.toFixed(1)} degrees Celsius.`;
    deliverMessage(msg, false, true);
  });

  el.btnAnnounceOuter.addEventListener("click", () => {
    if (!state.latest) return;
    const msg = state.unit === "F"
      ? `Outer drum temp ${Math.round(state.latest.drum_temp_f)} degrees Fahrenheit.`
      : `Outer drum temp ${state.latest.drum_temp_c.toFixed(1)} degrees Celsius.`;
    deliverMessage(msg, false, true);
  });

  el.btnUnitToggle.addEventListener("click", () => {
    state.unit = state.unit === "C" ? "F" : "C";
    try {
      window.localStorage.setItem(UNIT_STORAGE_KEY, state.unit);
    } catch (_err) {
      // Ignore storage errors
    }
    state.customAlertTriggered = false;
    applyUnitUI();
    renderSavedPlanPreview();
    if (el.dialogRoastPlan.open) {
      renderWizardStep(false);
    }
    updateArmedPlanBanner();
    if (state.latest) {
      renderState(state.latest);
    }
    deliverMessage(
      `Temperature units switched to ${state.unit === "C" ? "Celsius" : "Fahrenheit"}.`,
      false,
      true
    );
  });

  el.btnPrs.addEventListener("click", () => sendControl("prs", null, true));
  el.btnEmergencyCool.addEventListener("click", () => {
    playChime("alert");
    sendControl("emergency_cool", null, true);
  });

  function stepPreheat(deltaDeg) {
    if (!state.latest) return;
    const deltaC = state.unit === "F" ? (deltaDeg * 5) / 9 : deltaDeg;
    sendControl("set_preheat", state.latest.preheat_target_c + deltaC, false);
  }
  el.btnPreheatUp.addEventListener("click", () => stepPreheat(5));
  el.btnPreheatDown.addEventListener("click", () => stepPreheat(-5));
  wireSpinbutton(
    el.inputPreheat,
    (val) => {
      const targetC = state.unit === "F" ? fToC(val) : val;
      sendControl("set_preheat", targetC, false);
    },
    () => stepPreheat(5),
    () => stepPreheat(-5)
  );

  function stepPower(delta) {
    if (state.latest) sendControl("set_power", state.latest.power + delta, false);
  }
  el.btnPowerUp.addEventListener("click", () => stepPower(1));
  el.btnPowerDown.addEventListener("click", () => stepPower(-1));
  wireSpinbutton(
    el.inputPower,
    (val) => sendControl("set_power", Math.round(val), false),
    () => stepPower(1),
    () => stepPower(-1)
  );

  function stepFan(delta) {
    if (state.latest) sendControl("set_fan", state.latest.fan + delta, false);
  }
  el.btnFanUp.addEventListener("click", () => stepFan(1));
  el.btnFanDown.addEventListener("click", () => stepFan(-1));
  wireSpinbutton(
    el.inputFan,
    (val) => sendControl("set_fan", Math.round(val), false),
    () => stepFan(1),
    () => stepFan(-1)
  );

  function stepDrum(delta) {
    if (state.latest) sendControl("set_drum", state.latest.drum + delta, false);
  }
  el.btnDrumUp.addEventListener("click", () => stepDrum(1));
  el.btnDrumDown.addEventListener("click", () => stepDrum(-1));
  wireSpinbutton(
    el.inputDrum,
    (val) => sendControl("set_drum", Math.round(val), false),
    () => stepDrum(1),
    () => stepDrum(-1)
  );

  document.querySelectorAll(".btn-milestone").forEach((btn) => {
    btn.addEventListener("click", () => {
      playChime("ready");
      sendControl("mark_event", btn.getAttribute("data-event"), true);
    });
  });

  el.btnDropCool.addEventListener("click", () => {
    if (state.latest && state.latest.stage === "ROASTING") {
      sendControl("prs", null, true);
    } else {
      sendControl("emergency_cool", null, true);
    }
  });

  el.btnResetSim.addEventListener("click", () => {
    state.customAlertTriggered = false;
    state.firedRuleIndices = new Set();
    state.pendingGuidedRule = null;
    state.startAppliedForRoast = false;
    updateArmedPlanBanner();
    sendControl("reset", null, false);
  });

  async function checkUsbStatus(announceResult) {
    try {
      const res = await fetch("/api/usb/status", { cache: "no-store" });
      if (!res.ok) return;
      const info = await res.json();
      const probe = info.probe || {};
      let msg = "";
      if (info.active_mode === "usb") {
        msg = `Connected via USB to ${info.connected_model}.`;
      } else if (!probe.pyusb_installed) {
        msg = "USB driver package pyusb is not installed yet. Run pip install -r requirements.txt.";
      } else if (probe.devices_found && probe.devices_found.length > 0) {
        msg = `Detected ${probe.devices_found[0].model} on USB. Click Connect USB Roaster to link.`;
      } else if (info.last_error) {
        msg = info.last_error;
      } else {
        msg = "No Aillio Bullet detected on USB. Using Simulator Mode.";
      }
      el.usbStatusText.textContent = msg;
      if (announceResult) {
        deliverMessage(msg, false, true);
      }
    } catch (_err) {
      if (announceResult) {
        announce("Could not check USB status.", true);
      }
    }
  }

  el.btnUsbConnect.addEventListener("click", async () => {
    try {
      const res = await fetch("/api/usb/connect", { method: "POST" });
      const data = await res.json();
      if (data.state) renderState(data.state);
      el.usbStatusText.textContent = data.message || "USB connection attempt finished.";
      deliverMessage(data.message || "USB connection attempt finished.", !data.ok, true);
    } catch (_err) {
      announce("Could not reach the Bullet R2 server.", true);
    }
  });

  el.btnUseSimulator.addEventListener("click", async () => {
    try {
      const res = await fetch("/api/usb/simulator", { method: "POST" });
      const data = await res.json();
      if (data.state) renderState(data.state);
      deliverMessage(data.message || "Switched to Simulator Mode.", false, true);
    } catch (_err) {
      announce("Could not reach the Bullet R2 server.", true);
    }
  });

  el.btnUsbCheck.addEventListener("click", () => checkUsbStatus(true));

  function setAutoSpeakInterval(rawSeconds) {
    if (state.autoSpeakTimer) {
      window.clearInterval(state.autoSpeakTimer);
      state.autoSpeakTimer = null;
    }
    let seconds = Math.round(Number(rawSeconds) || 0);
    if (seconds < 10) {
      seconds = 0;
    } else if (seconds > 120) {
      seconds = 120;
    }
    const label = seconds === 0 ? "Off, 0 seconds" : `Every ${seconds} seconds`;
    syncSpinbutton(el.inputAutospeak, seconds, 0, 120, label);
    el.inputAutospeak.value = String(seconds);

    if (seconds > 0) {
      state.autoSpeakTimer = window.setInterval(() => {
        if (state.latest && state.latest.stage !== "OFF") {
          deliverMessage(buildStatusSpeech(state.latest), false, true);
        }
      }, seconds * 1000);
      deliverMessage(`Auto-announce set to every ${seconds} seconds.`, false, true);
    } else {
      deliverMessage("Auto-announce turned off.", false, true);
    }
  }

  function stepAutoSpeakUp() {
    const cur = parseInt(el.inputAutospeak.value, 10) || 0;
    const next = cur < 10 ? 10 : Math.min(120, cur + 10);
    setAutoSpeakInterval(next);
  }

  function stepAutoSpeakDown() {
    const cur = parseInt(el.inputAutospeak.value, 10) || 0;
    const next = cur <= 10 ? 0 : cur - 10;
    setAutoSpeakInterval(next);
  }

  el.btnAutospeakUp.addEventListener("click", stepAutoSpeakUp);
  el.btnAutospeakDown.addEventListener("click", stepAutoSpeakDown);
  wireSpinbutton(el.inputAutospeak, setAutoSpeakInterval, stepAutoSpeakUp, stepAutoSpeakDown);

  document.addEventListener("keydown", (e) => {
    if (el.dialogRoastPlan.open && e.altKey && e.key.toLowerCase() === "a") {
      const armBtn = document.getElementById("btn-wiz-arm-plan");
      if (armBtn) {
        e.preventDefault();
        armBtn.click();
      }
      return;
    }
    if (el.dialogRoastPlan.open && e.altKey && e.key.toLowerCase() === "b") {
      const backBtn = document.getElementById("btn-wiz-back");
      if (backBtn) {
        e.preventDefault();
        backBtn.click();
      }
      return;
    }
    if (document.querySelector("dialog[open]")) return;
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toUpperCase() : "";
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;

    const key = e.key.toLowerCase();
    if (key === "x" && e.shiftKey) {
      e.preventDefault();
      el.btnEmergencyCool.click();
    } else if (key === "c") {
      e.preventDefault();
      el.btnSpeakStatus.click();
    } else if (key === "b") {
      e.preventDefault();
      el.btnAnnounceBean.click();
    } else if (key === "o") {
      e.preventDefault();
      el.btnAnnounceOuter.click();
    } else if (key === "n") {
      e.preventDefault();
      el.btnPrs.click();
    } else if (key === " " && tag !== "BUTTON" && tag !== "A" && tag !== "SUMMARY") {
      e.preventDefault();
      el.btnPrs.click();
    } else if (key === "q") {
      e.preventDefault();
      el.btnPowerUp.click();
    } else if (key === "a") {
      e.preventDefault();
      el.btnPowerDown.click();
    } else if (key === "w") {
      e.preventDefault();
      el.btnFanUp.click();
    } else if (key === "s") {
      e.preventDefault();
      el.btnFanDown.click();
    } else if (key === "e") {
      e.preventDefault();
      el.btnDrumUp.click();
    } else if (key === "d") {
      e.preventDefault();
      el.btnDrumDown.click();
    } else if (key === "1") {
      e.preventDefault();
      sendControl("mark_event", "Yellowing", true);
    } else if (key === "2") {
      e.preventDefault();
      sendControl("mark_event", "First Crack", true);
    } else if (key === "3") {
      e.preventDefault();
      sendControl("mark_event", "Second Crack", true);
    }
  });

  // Focus Start Roast button immediately on load (and fallback for WebView2)
  window.addEventListener("DOMContentLoaded", () => {
    el.btnPrs.focus();
    window.setTimeout(() => {
      if (!document.querySelector("dialog[open]") && document.activeElement === document.body) {
        el.btnPrs.focus();
      }
    }, 150);
  });

  fetchState();
  fetchLanInfo();
  window.setInterval(fetchState, 1000);
})();
