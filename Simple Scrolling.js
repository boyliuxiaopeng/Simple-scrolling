// ==UserScript==
// @name         Simple Scrolling
// @name:zh-CN   简单滑块
// @namespace    https://greasyfork.org/users/82488
// @website  https://github.com/boyliuxiaopeng/Simple-scrolling
// @version      2.0.0
// @description  Lightweight floating scroll helper with drag, shortcuts, theme colors, settings, and native dialog
// @description:zh-CN  轻量级悬浮滚动助手，为任意网页添加浮动的滑块，实现快速的上下滑动，支持拖拽、快捷键、主题配色、设置面板和原生设置对话框
// @author       暖色浮余生
// @match        *://*/*
// @run-at       document-idle
// @noframes
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @license      MIT
// ==/UserScript==

(function () {
  'use strict';

  /*
   * 1. 常量与默认值 / CONSTANTS & DEFAULTS
   */

  /** GM_* 和 localStorage 共用的存储键名。
   *  Key used for both GM_* and localStorage. */
  const STORAGE_KEY = 'ScrollHelperConfig';

  /** 悬浮面板的 DOM id，每个页面必须唯一。
   *  DOM id of the floating panel. Must be unique per page. */
  const PANEL_ID = 'scroll-helper-panel';

  /** 指针移动超过此距离 (px) 才认定为拖拽。
   *  Minimum pointer movement (px) before a drag is recognised. */
  const DRAG_THRESHOLD = 5;

  /** 图标风格循环顺序（右键/长按切换）。
   *  Ordered list — decides the right-click / long-press cycle sequence. */
  const ICON_STYLE_ORDER = ['outline', 'chevron', 'solid', 'rounded'];

  /** 设置对话框中两个快捷键的可选项。
   *  Options shown in the settings dialog for the two shortcut keys. */
  const TOP_KEY_OPTIONS = ['ArrowUp', 'PageUp', 'Home', 'k', 'K', 'w', 'W'];
  const BOTTOM_KEY_OPTIONS = ['ArrowDown', 'PageDown', 'End', 'j', 'J', 's', 'S'];

  /** 实时 MediaQueryList 对象——每次访问时重新求值。
   *  Live MediaQueryList objects — evaluate on every access. */
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const prefersDarkScheme = window.matchMedia('(prefers-color-scheme: dark)');

  /**
   * 经过校验的默认回退值。所有写入 config 的值都会按下述范围校验。
   * Sanity-checked fallback values.
   * Every value written to config will be validated against the ranges below.
   *
   * 使用 Object.freeze 冻结，防止运行时意外篡改默认值。
   * Frozen with Object.freeze to prevent accidental mutation at runtime.
   */
  const defaultConfig = Object.freeze({
    scrollKeys: { top: 'ArrowUp', bottom: 'ArrowDown' },
    autoShow: true,
    iconSize: 18,          // px — 控制按钮尺寸 (iconSize+18) / controls button dimensions
    iconStyle: 'outline',
    iconStroke: 2.25,      // px — 适用于 Outline、Chevron 和 Rounded / applies to those three styles
    iconScale: 58,         // %  — 图标相对按钮的大小比例 / icon-to-button size ratio
    iconGap: 8,            // px — 按钮之间的垂直间距 / vertical gap between buttons
    borderRadius: 12,      // px — 按钮圆角 / button corner rounding
    panelOpacity: 60,      // %  — 面板整体透明度 / overall panel opacity
    iconPos: { right: 30, bottom: 100 },  // px — 以右下角为锚点 / anchored to bottom-right
    darkMode: false,
    keyEnabled: true,
    lightColor: '#007BFF',
    darkColor: '#444444',
    settingsColor: '#FFB800'
  });


  /*
   * 2. 存储（GM_* 优先，localStorage 兜底） / STORAGE
   */

  /** 读取原始配置字符串。优先使用 GM 存储以跨站点共享设置；
   *  无 GM 时回退到按域名的 localStorage。
   *  Read raw config string. Prefers GM storage so settings are shared
   *  across all sites; falls back to per-origin localStorage. */
  function readStoredConfig() {
    if (typeof GM_getValue === 'function') {
      return GM_getValue(STORAGE_KEY, '{}');
    }
    return localStorage.getItem(STORAGE_KEY) || '{}';
  }

  /** 写入原始配置字符串。 / Write raw config string. */
  function writeStoredConfig(raw) {
    if (typeof GM_setValue === 'function') {
      GM_setValue(STORAGE_KEY, raw);
      return;
    }
    localStorage.setItem(STORAGE_KEY, raw);
  }

  /** 解析存储的 JSON；任何异常均返回 {}，由默认值接管。
   *  Parse stored JSON; return {} on any failure so defaults kick in. */
  function safeParseConfig() {
    try {
      return JSON.parse(readStoredConfig());
    } catch (error) {
      console.warn('[Simple Scrolling] Failed to read saved config. Defaults restored.', error);
      return {};
    }
  }


  /*
   * 3. 校验与合并 / VALIDATION & MERGE
   */

  /** 判断是否为普通对象（排除 null 与数组）。
   *  Check whether a value is a plain object (excluding null and arrays). */
  function isPlainObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  }

  /** 将数值限制在 [min, max] 范围内；输入不是有效数字时返回 fallback。
   *  Clamp a numeric value; return fallback when the input is not a finite number. */
  function clamp(value, min, max, fallback) {
    const number = Number(value);
    if (!Number.isFinite(number)) {
      return fallback;
    }
    return Math.min(Math.max(number, min), max);
  }

  /** 只接受 CSS 合法的 #rgb / #rgba / #rrggbb / #rrggbbaa 十六进制颜色字符串。
   *  Accept only valid CSS #rgb / #rgba / #rrggbb / #rrggbbaa hex colours. */
  function sanitizeColor(value, fallback) {
    return typeof value === 'string' &&
      /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(value)
      ? value
      : fallback;
  }

  /** 将值安全转换为布尔，显式处理字符串 'false'/'0' 等，避免 Boolean('false') → true。
   *  Safely coerce a value to boolean, explicitly handling 'false'/'0' etc. to avoid Boolean('false') → true. */
  function toBool(value) {
    if (value === true || value === 'true' || value === 1 || value === '1') return true;
    return false;
  }

  /**
   * 将存储的覆盖值深合并到 defaultConfig 中，并对每个字段做范围约束。
   * 这是所有配置流转的唯一入口——无论来自存储还是设置对话框。
   *
   * Deep-merge stored overrides into defaultConfig and constrain every
   * field.  This is the single funnel through which all config flows —
   * whether from storage or the settings dialog.
   */
  function mergeConfig(rawConfig) {
    if (!isPlainObject(rawConfig)) {
      rawConfig = {};
    }

    const rawScrollKeys = isPlainObject(rawConfig.scrollKeys) ? rawConfig.scrollKeys : {};
    const rawIconPos = isPlainObject(rawConfig.iconPos) ? rawConfig.iconPos : {};

    const merged = {
      ...defaultConfig,
      ...rawConfig,
      // 深合并嵌套对象，避免部分覆盖时丢失子键。
      // Deep-merge nested objects so partial overrides don't lose keys.
      scrollKeys: {
        ...defaultConfig.scrollKeys,
        ...rawScrollKeys
      },
      iconPos: {
        ...defaultConfig.iconPos,
        ...rawIconPos
      }
    };

    // 数值范围——硬限制，与设置对话框的输入范围保持一致。
    // Numeric ranges — hard limits that match the settings-dialog inputs.
    merged.iconSize       = clamp(merged.iconSize,       14, 48,   defaultConfig.iconSize);
    merged.iconStroke     = clamp(merged.iconStroke,      1,  4,   defaultConfig.iconStroke);
    merged.iconScale      = clamp(merged.iconScale,      40, 75,   defaultConfig.iconScale);
    merged.iconGap        = clamp(merged.iconGap,         4, 20,   defaultConfig.iconGap);
    merged.borderRadius   = clamp(merged.borderRadius,    0, 24,   defaultConfig.borderRadius);
    merged.panelOpacity   = clamp(merged.panelOpacity,   20, 100,  defaultConfig.panelOpacity);
    merged.iconPos.right  = clamp(merged.iconPos.right,   0, 9999, defaultConfig.iconPos.right);
    merged.iconPos.bottom = clamp(merged.iconPos.bottom,  0, 9999, defaultConfig.iconPos.bottom);

    // 枚举值与布尔值归一化。
    // Enums & booleans.
    merged.iconStyle = ICON_STYLE_ORDER.includes(merged.iconStyle)
      ? merged.iconStyle
      : 'outline';
    merged.autoShow   = toBool(merged.autoShow);
    merged.darkMode   = toBool(merged.darkMode);
    merged.keyEnabled = toBool(merged.keyEnabled);

    // 颜色安全性校验。
    // Color safety.
    merged.lightColor    = sanitizeColor(merged.lightColor,    defaultConfig.lightColor);
    merged.darkColor     = sanitizeColor(merged.darkColor,     defaultConfig.darkColor);
    merged.settingsColor = sanitizeColor(merged.settingsColor, defaultConfig.settingsColor);

    // 快捷键必须在允许列表中，否则回退默认值。
    // Shortcut keys must be in the allowed lists, otherwise fall back to defaults.
    merged.scrollKeys.top = TOP_KEY_OPTIONS.includes(merged.scrollKeys.top)
      ? merged.scrollKeys.top
      : defaultConfig.scrollKeys.top;
    merged.scrollKeys.bottom = BOTTOM_KEY_OPTIONS.includes(merged.scrollKeys.bottom)
      ? merged.scrollKeys.bottom
      : defaultConfig.scrollKeys.bottom;

    return merged;
  }

  /** 整个脚本唯一使用的可变配置对象。
   *  The single mutable configuration object used by the entire script. */
  const config = mergeConfig(safeParseConfig());


  /*
   * 4. 可变运行时状态 / MUTABLE RUNTIME STATE
   */

  const state = {
    panel: null,           // HTMLElement — 悬浮 div / the floating div
    isDragged: false,      // 指针移动超过 DRAG_THRESHOLD 后置为 true / set after pointer moved past threshold
    dragCleanup: null,     // function — 拆除指针事件监听 / tears down pointer listeners
    scrollCleanup: null,   // function — 拆除滚动/窗口大小监听 / tears down scroll/resize listeners
    keydownHandler: null,  // function — 当前键盘监听器 / the current keyboard listener
    mediaHandler: null,    // function — 监听系统配色方案变化 / listens for prefers-color-scheme changes
    suppressClickUntil: 0  // number — 长按后短时间内阻止合成 click / suppress synthetic click briefly after long-press
  };


  /*
   * 5. 滚动辅助函数 / SCROLLING HELPERS
   */

  /** 实际控制视口滚动的元素。
   *  The element that actually scrolls the viewport. */
  function getScrollRoot() {
    return document.scrollingElement || document.documentElement || document.body;
  }

  /** 最大垂直滚动距离（总可滚动高度 − 视口高度）。
   *  Maximum vertical scroll offset (total scrollable height − viewport). */
  function getMaxScrollTop() {
    const root = getScrollRoot();
    return Math.max(0, root.scrollHeight - window.innerHeight);
  }

  /** 尊重操作系统的 "减少动态效果" 偏好设置。
   *  Respect the OS "reduce motion" preference. */
  function getScrollBehavior() {
    return prefersReducedMotion.matches ? 'auto' : 'smooth';
  }

  /** 持久化当前配置。已包裹 try/catch，调用方无需自行处理异常。
   *  Persist current config. Wrapped so callers don't each need try/catch. */
  function saveConfig() {
    try {
      writeStoredConfig(JSON.stringify(config));
    } catch (error) {
      console.warn('[Simple Scrolling] Failed to save config.', error);
    }
  }

  /** 当按钮应使用深色配色方案时返回 true。
   *  True when buttons should use the dark color scheme. */
  function shouldUseDarkMode() {
    return config.darkMode || prefersDarkScheme.matches;
  }

  /** 估算面板尺寸，确保拖拽时不会被拖出屏幕。
   *  当面板已挂载时使用实测值，否则使用基于配置的计算值。
   *  Estimate panel dimensions so dragging never pushes it off-screen.
   *  Uses live measurements when the panel exists, otherwise calculated defaults. */
  function getPanelSize() {
    if (state.panel) {
      return {
        width: state.panel.offsetWidth  || (config.iconSize + 18),
        height: state.panel.offsetHeight ||
                ((config.iconSize + 18) * 4 + config.iconGap * 3)
      };
    }
    const buttonSize = config.iconSize + 18;
    return { width: buttonSize, height: buttonSize * 4 + config.iconGap * 3 };
  }

  /** 将面板位置限制在视口范围内，确保面板完全可见。
   *  Clamp the position so the entire panel stays visible. */
  function limitToViewport(position) {
    const { width, height } = getPanelSize();
    position.right  = clamp(position.right,  0,
      Math.max(0, window.innerWidth  - width),  defaultConfig.iconPos.right);
    position.bottom = clamp(position.bottom, 0,
      Math.max(0, window.innerHeight - height), defaultConfig.iconPos.bottom);
  }

  /** 返回被限制在当前视口内的位置副本，不修改原始 config.iconPos。
   *  Return a viewport-clamped copy of position without mutating config.iconPos. */
  function getClampedPos(sourcePos) {
    const pos = { ...(sourcePos || config.iconPos) };
    limitToViewport(pos);
    return pos;
  }


  /*
   * 6. 滚动动作 / SCROLL ACTIONS
   */

  function scrollToTop() {
    window.scrollTo({ top: 0, behavior: getScrollBehavior() });
  }

  function scrollToMiddle() {
    window.scrollTo({ top: getMaxScrollTop() / 2, behavior: getScrollBehavior() });
  }

  function scrollToBottom() {
    window.scrollTo({ top: getMaxScrollTop(), behavior: getScrollBehavior() });
  }


  /*
   * 7. SVG 图标系统 / SVG ICON SYSTEM
   */

  /** Outline 和 Chevron 共用的齿轮图标 (Feather, MIT)。
   *  Shared gear icon used by Outline and Chevron (Feather, MIT). */
  const FEATHER_GEAR = '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>';

  /** Solid 和 Rounded 共用的实心路径集 (Material gear, Apache-2.0)。
   *  Shared filled-path set used by Solid and Rounded (Material gear, Apache-2.0). */
  const FILLED_PATHS = {
    top:      '<path d="M12 6 L19 18 L5 18 Z"/>',
    middle:   '<rect x="4" y="10.5" width="16" height="3" rx="1.5"/>',
    bottom:   '<path d="M12 18 L5 6 L19 6 Z"/>',
    settings: '<path d="M19.43 12.98c.04-.32.07-.64.07-.98 0-.34-.03-.66-.07-.98l2.11-1.65c.19-.15.24-.42.12-.64l-2-3.46c-.12-.22-.39-.3-.61-.22l-2.49 1c-.52-.4-1.08-.73-1.69-.98l-.38-2.65C14.46 2.18 14.25 2 14 2h-4c-.25 0-.46.18-.49.42l-.38 2.65c-.61.25-1.17.59-1.69.98l-2.49-1c-.23-.09-.49 0-.61.22l-2 3.46c-.13.22-.07.49.12.64l2.11 1.65c-.04.32-.07.65-.07.98 0 .33.03.66.07.98l-2.11 1.65c-.19.15-.24.42-.12.64l2 3.46c.12.22.39.3.61.22l2.49-1c.52.4 1.08.73 1.69.98l.38 2.65c.03.24.24.42.49.42h4c.25 0 .46-.18.49-.42l.38-2.65c.61-.25 1.17-.59 1.69-.98l2.49 1c.23.09.49 0 .61-.22l2-3.46c.12-.22.07-.49-.12-.64l-2.11-1.65zM12 15.5c-1.93 0-3.5-1.57-3.5-3.5s1.57-3.5 3.5-3.5 3.5 1.57 3.5 3.5-1.57 3.5-3.5 3.5z"/>'
  };

  const ICON_SETS = {
    outline: {
      render: 'stroke',
      paths: {
        top:      '<line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/>',
        middle:   '<line x1="5" y1="12" x2="19" y2="12"/>',
        bottom:   '<line x1="12" y1="5" x2="12" y2="19"/><polyline points="19 12 12 19 5 12"/>',
        settings: FEATHER_GEAR
      }
    },
    chevron: {
      render: 'stroke',
      paths: {
        top:      '<polyline points="5 13 12 6 19 13"/><polyline points="5 19 12 12 19 19"/>',
        middle:   '<line x1="5" y1="12" x2="19" y2="12"/>',
        bottom:   '<polyline points="5 5 12 12 19 5"/><polyline points="5 11 12 18 19 11"/>',
        settings: FEATHER_GEAR
      }
    },
    solid: {
      render: 'fill',
      paths: FILLED_PATHS
    },
    rounded: {
      render: 'fillRound',
      paths: FILLED_PATHS
    }
  };

  /**
   * 为单个按钮构建内联 <svg> 字符串。
   * Build an inline <svg> string for one button.
   */
  function buildIcon(name, size) {
    const set = ICON_SETS[config.iconStyle] || ICON_SETS.outline;
    let paint;
    if (set.render === 'fill') {
      paint = 'fill="currentColor" stroke="none"';
    } else if (set.render === 'fillRound') {
      paint = `fill="currentColor" stroke="currentColor" stroke-width="${config.iconStroke}" stroke-linecap="round" stroke-linejoin="round"`;
    } else {
      paint = `fill="none" stroke="currentColor" stroke-width="${config.iconStroke}" stroke-linecap="round" stroke-linejoin="round"`;
    }
    return `<svg viewBox="0 0 24 24" ${paint} aria-hidden="true" focusable="false" style="width:${size}px;height:${size}px;display:block;pointer-events:none">${set.paths[name] || ''}</svg>`;
  }

  /** 切换到下一个图标风格，持久化并重新渲染。
   *  Advance to the next icon style, persist, and re-render. */
  function cycleIconStyle() {
    const idx = ICON_STYLE_ORDER.indexOf(config.iconStyle);
    config.iconStyle = ICON_STYLE_ORDER[(idx + 1) % ICON_STYLE_ORDER.length];
    saveConfig();
    render();
  }


  /*
   * 8. 按钮工厂 / BUTTON FACTORY
   */

  /**
   * 创建一个带有内联 SVG、悬停/按下动画以及点击处理的 DOM 按钮。
   * 对于设置按钮（id === 'scroll-settings'），额外注册右键/长按切换图标风格的事件，
   * 并通过 button._settingsCleanup 暴露清理函数，供 destroyPanel 调用。
   *
   * Create one DOM button with inline SVG, hover/press animation, and click handling.
   * For the settings button (id === 'scroll-settings'), also registers right-click /
   * long-press listeners for icon-style cycling, and exposes a cleanup function via
   * button._settingsCleanup for destroyPanel.
   */
  function createButton(id, iconName, title, onClick) {
    var isSettingsButton = id === 'scroll-settings';
    var background = isSettingsButton
      ? config.settingsColor
      : (shouldUseDarkMode() ? config.darkColor : config.lightColor);

    var button = document.createElement('button');
    button.id = id;
    button.type = 'button';
    button.innerHTML = buildIcon(iconName, Math.round((config.iconSize + 18) * (config.iconScale / 100)));
    button.title = title;
    button.setAttribute('aria-label', title);

    Object.assign(button.style, {
      all: 'unset',
      width: `${config.iconSize + 18}px`,
      height: `${config.iconSize + 18}px`,
      borderRadius: `${config.borderRadius}px`,
      background: background,
      color: '#FFFFFF',
      cursor: 'pointer',
      boxShadow: '0 1px 4px rgba(0, 0, 0, 0.2)',
      display: 'grid',
      placeItems: 'center',
      userSelect: 'none',
      transition: 'transform 0.18s ease, box-shadow 0.18s ease'
    });

    // ---- 视觉反馈（悬停 / 按下 / 键盘焦点） / visual feedback ----
    button.addEventListener('mouseenter', function () {
      button.style.transform = 'scale(1.08)';
      button.style.boxShadow = '0 4px 12px rgba(0, 0, 0, 0.22)';
    });
    button.addEventListener('mouseleave', function () {
      button.style.transform = 'scale(1)';
      button.style.boxShadow = '0 1px 4px rgba(0, 0, 0, 0.2)';
    });
    button.addEventListener('mousedown', function () {
      button.style.transform = 'scale(0.94)';
    });
    // mouseup 时检测指针是否仍在按钮上方，避免拖出后按钮卡在放大状态。
    // On mouseup, check whether the pointer is still over the button to prevent
    // a stuck enlarged state when releasing outside the button.
    button.addEventListener('mouseup', function () {
      button.style.transform = button.matches(':hover') ? 'scale(1.08)' : 'scale(1)';
    });
    button.addEventListener('focus', function () {
      if (button.matches(':focus-visible')) {
        button.style.outline = '2px solid #FFFFFF';
        button.style.outlineOffset = '2px';
      }
    });
    button.addEventListener('blur', function () {
      button.style.outline = 'none';
    });

    // 仅使用原生 click：避免外部按下、移入按钮松开时的 pointerup 误触，同时天然支持键盘操作。
    // Use native click only: prevents misfires from dragging onto a button and naturally supports keyboard activation.
    button.addEventListener('click', function (event) {
      if (state.isDragged || Date.now() < state.suppressClickUntil) {
        state.isDragged = false;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      onClick();
    });

    // ---- 设置按钮专属：右键 / 长按 切换图标风格 ----
    // Settings button only: right-click / long-press to cycle icon style.
    if (isSettingsButton) {
      // 右键齿轮 → 切换图标风格（桌面端）
      // Right-click the gear → cycle icon style (desktop)
      button.addEventListener('contextmenu', function (event) {
        event.preventDefault();
        cycleIconStyle();
      });

      // 长按齿轮 → 切换图标风格（移动端，无右键）
      // Long-press the gear → cycle icon style (mobile, no right-click)
      (function () {
        var pressTimer = null;

        var onPressDown = function (event) {
          if (event.button !== 0 && event.pointerType === 'mouse') return;
          clearTimeout(pressTimer);
          pressTimer = setTimeout(function () {
            if (!state.isDragged) {
              // 400ms 内阻止紧随其后的合成 click，避免面板重建后误打开设置。
              // Suppress synthetic click within 400ms to avoid accidentally opening settings after panel rebuild.
              state.suppressClickUntil = Date.now() + 400;
              cycleIconStyle();
            }
          }, 600);
        };

        var clearPress = function () {
          clearTimeout(pressTimer);
          pressTimer = null;
        };

        button.addEventListener('pointerdown', onPressDown);
        button.addEventListener('pointerup', clearPress);
        button.addEventListener('pointercancel', clearPress);
        button.addEventListener('pointerleave', clearPress);
        button.addEventListener('contextmenu', clearPress);

        // 暴露清理函数，供 destroyPanel 调用，确保事件监听不残留。
        // Expose cleanup so destroyPanel can tear down these listeners.
        button._settingsCleanup = function () {
          button.removeEventListener('pointerdown', onPressDown);
          button.removeEventListener('pointerup', clearPress);
          button.removeEventListener('pointercancel', clearPress);
          button.removeEventListener('pointerleave', clearPress);
          button.removeEventListener('contextmenu', clearPress);
          button._settingsCleanup = null;
        };
      })();
    }

    return button;
  }


  /*
   * 9. 面板生命周期 / PANEL LIFECYCLE
   */

  /** 拆除所有事件监听并从 DOM 中移除面板。
   *  Tear down all listeners and remove the panel from the DOM. */
  function destroyPanel() {
    if (typeof state.dragCleanup === 'function') {
      state.dragCleanup();
      state.dragCleanup = null;
    }
    if (typeof state.scrollCleanup === 'function') {
      state.scrollCleanup();
      state.scrollCleanup = null;
    }
    if (state.keydownHandler) {
      document.removeEventListener('keydown', state.keydownHandler);
      state.keydownHandler = null;
    }
    if (state.mediaHandler) {
      prefersDarkScheme.removeEventListener('change', state.mediaHandler);
      state.mediaHandler = null;
    }
    if (state.panel) {
      // 清理设置按钮上的长按 / 右键监听，避免内存泄漏。
      // Tear down long-press / right-click listeners on the settings button to prevent memory leaks.
      var settingsBtn = state.panel.querySelector('#scroll-settings');
      if (settingsBtn && typeof settingsBtn._settingsCleanup === 'function') {
        settingsBtn._settingsCleanup();
      }
      state.panel.remove();
      state.panel = null;
    }
  }

  /**
   * 页面在顶部时隐藏面板（autoShow 模式）。
   * 关闭 autoShow 后面板始终可见。
   */
  function updatePanelVisibility() {
    if (!state.panel) return;
    if (!config.autoShow) {
      state.panel.style.display = 'flex';
      return;
    }
    state.panel.style.display = window.scrollY > 200 ? 'flex' : 'none';
  }

  /** 绑定滚动与窗口大小变化的监听，并立即同步可见性状态。
   *  Bind scroll + resize listeners and immediately sync visibility. */
  function bindScrollVisibility() {
    updatePanelVisibility();

    var handleScroll = function () { updatePanelVisibility(); };
    var handleResize = function () {
      // 仅对显示坐标做视口限制，不覆盖用户保存的原始位置。
      // Clamp only the rendered copy so temporary narrow viewports don't overwrite saved coordinates.
      var pos = getClampedPos();
      if (state.panel) {
        state.panel.style.right = `${pos.right}px`;
        state.panel.style.bottom = `${pos.bottom}px`;
      }
      updatePanelVisibility();
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleResize, { passive: true });

    state.scrollCleanup = function () {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleResize);
    };
  }


  /*
   * 10. 指针事件拖拽系统 / POINTER-EVENT DRAG SYSTEM
   */

  function bindDrag() {
    var pointerId = null;
    var captureTarget = null;
    var originX = 0;
    var originY = 0;
    var lastX = 0;
    var lastY = 0;
    var dragPos = null;

    var onPointerMove = function (event) {
      if (pointerId === null || !state.panel || event.pointerId !== pointerId || !dragPos) {
        return;
      }

      if (Math.abs(event.clientX - originX) > DRAG_THRESHOLD ||
          Math.abs(event.clientY - originY) > DRAG_THRESHOLD) {
        state.isDragged = true;
      }

      var dx = event.clientX - lastX;
      var dy = event.clientY - lastY;

      dragPos.right -= dx;
      dragPos.bottom -= dy;
      limitToViewport(dragPos);

      state.panel.style.right = `${dragPos.right}px`;
      state.panel.style.bottom = `${dragPos.bottom}px`;

      lastX = event.clientX;
      lastY = event.clientY;
    };

    var onPointerUp = function (event) {
      if (pointerId === null || event.pointerId !== pointerId) return;

      pointerId = null;
      if (captureTarget && captureTarget.hasPointerCapture(event.pointerId)) {
        captureTarget.releasePointerCapture(event.pointerId);
      }
      captureTarget = null;

      // 仅在确实发生了拖拽时才写回并持久化坐标。
      // Persist coordinates only when an actual drag occurred.
      if (state.isDragged && dragPos) {
        config.iconPos = {
          right: Math.round(dragPos.right),
          bottom: Math.round(dragPos.bottom)
        };
        saveConfig();
      }
      dragPos = null;
      state.isDragged = false;
    };

    var onPointerDown = function (event) {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      if (event.target !== state.panel) return;

      state.isDragged = false;
      pointerId = event.pointerId;
      originX = lastX = event.clientX;
      originY = lastY = event.clientY;
      dragPos = getClampedPos();
      captureTarget = state.panel;
      captureTarget.setPointerCapture(event.pointerId);
    };

    state.panel.addEventListener('pointerdown', onPointerDown);
    state.panel.addEventListener('pointermove', onPointerMove);
    state.panel.addEventListener('pointerup', onPointerUp);
    state.panel.addEventListener('pointercancel', onPointerUp);

    state.dragCleanup = function () {
      if (state.panel) {
        state.panel.removeEventListener('pointerdown', onPointerDown);
        state.panel.removeEventListener('pointermove', onPointerMove);
        state.panel.removeEventListener('pointerup', onPointerUp);
        state.panel.removeEventListener('pointercancel', onPointerUp);
      }
    };
  }


  /*
   * 11. 设置对话框 / SETTINGS DIALOG
   */

  /** 根据深浅色模式返回对话框配色方案。
   *  Return colour tokens for the settings dialog based on dark/light mode. */
  function getDialogTheme(isDark) {
    if (isDark) {
      return {
        bg: '#1f2329',
        text: '#e6edf3',
        muted: '#9da7b3',
        cardBg: '#2b313a',
        inputBg: '#161b22',
        inputBorder: '#444c56',
        btnBg: '#30363d',
        btnBorder: '#484f58',
        primaryBg: '#2f81f7',
        primaryText: '#ffffff'
      };
    }
    return {
      bg: '#ffffff',
      text: '#222222',
      muted: '#666666',
      cardBg: '#f9f9f9',
      inputBg: '#ffffff',
      inputBorder: '#cccccc',
      btnBg: '#f0f0f0',
      btnBorder: '#dddddd',
      primaryBg: '#007BFF',
      primaryText: '#ffffff'
    };
  }

  /** 构建设置表单 HTML。所有 ID 均有前缀以避免与宿主页面冲突。
   *  Build the settings form HTML. All IDs are prefixed to avoid clashes. */
  function buildSettingsHtml(colorPresets, theme) {
    var inputStyle = `background:${theme.inputBg};color:${theme.text};border:1px solid ${theme.inputBorder};border-radius:4px;padding:3px 6px`;
    var presetBtnStyle = `padding:8px 12px;background:${theme.btnBg};color:${theme.text};border:1px solid ${theme.btnBorder};border-radius:4px;cursor:pointer;font-size:12px`;

    return [
      '<div style="text-align:left;max-height:500px;overflow-y:auto;font-size:14px;line-height:1.5">',

      // ---- 颜色预设 / colour presets ----
      `<div style="margin-bottom:15px;padding:10px;background:${theme.cardBg};border-radius:6px">`,
        '<p style="margin:0 0 10px 0;font-weight:bold;font-size:14px">Color presets / 颜色预设</p>',
        '<div style="display:flex;gap:6px;flex-wrap:wrap">',
          Object.entries(colorPresets).map(function (entry) {
            var name = entry[0], colors = entry[1];
            return [
              '<button type="button"',
              `data-light="${colors.light}"`,
              `data-dark="${colors.dark}"`,
              `data-settings="${colors.settings}"`,
              'class="scroll-helper-preset"',
              `style="${presetBtnStyle}"`,
              `>${name}</button>`
            ].join(' ');
          }).join(''),
        '</div>',
      '</div>',

      // ---- 外观 / appearance ----
      '<label>Icon size / 图标大小 (px): ',
        `<input type="number" id="set-iconSize" min="14" max="48" value="${config.iconSize}" style="width:64px;${inputStyle}">`,
      '</label><br><br>',

      '<label>Icon style / 图标风格: ',
        `<select id="set-iconStyle" style="width:120px;${inputStyle}">`,
          ICON_STYLE_ORDER.map(function (style) {
            var sel = config.iconStyle === style ? ' selected' : '';
            return `<option value="${style}"${sel}>${style.charAt(0).toUpperCase() + style.slice(1)}</option>`;
          }).join(''),
        '</select>',
      '</label><br><br>',

      '<label>Icon scale / 图标缩放 (%): ',
        `<input type="number" id="set-iconScale" min="40" max="75" value="${config.iconScale}" style="width:64px;${inputStyle}">`,
      '</label><br><br>',

      '<label>Stroke width / 描边宽度 (not Solid): ',
        `<input type="number" id="set-iconStroke" min="1" max="4" step="0.25" value="${config.iconStroke}" style="width:64px;${inputStyle}">`,
      '</label><br><br>',

      '<label>Button gap / 按钮间距 (px): ',
        `<input type="number" id="set-iconGap" min="4" max="20" value="${config.iconGap}" style="width:64px;${inputStyle}">`,
      '</label><br><br>',

      '<label>Corner radius / 圆角 (px): ',
        `<input type="number" id="set-radius" min="0" max="24" value="${config.borderRadius}" style="width:64px;${inputStyle}">`,
      '</label><br><br>',

      '<label>Opacity / 透明度 (%): ',
        `<input type="number" id="set-opacity" min="20" max="100" value="${config.panelOpacity}" style="width:64px;${inputStyle}">`,
      '</label><br><br>',

      // ---- 颜色 / colours ----
      '<label>Light color / 浅色: ',
        `<input type="color" id="set-lightColor" value="${config.lightColor}" style="width:60px;height:30px;cursor:pointer;vertical-align:middle;border:1px solid ${theme.inputBorder};background:transparent">`,
      '</label><br><br>',

      '<label>Dark color / 深色: ',
        `<input type="color" id="set-darkColor" value="${config.darkColor}" style="width:60px;height:30px;cursor:pointer;vertical-align:middle;border:1px solid ${theme.inputBorder};background:transparent">`,
      '</label><br><br>',

      '<label>Settings color / 设置按钮色: ',
        `<input type="color" id="set-settingsColor" value="${config.settingsColor}" style="width:60px;height:30px;cursor:pointer;vertical-align:middle;border:1px solid ${theme.inputBorder};background:transparent">`,
      '</label><br><br>',

      // ---- 行为 / behaviour ----
      `<label><input type="checkbox" id="set-autoShow"${config.autoShow ? ' checked' : ''}> Auto show only after scrolling / 仅滚动后显示</label><br><br>`,

      '<label>Top shortcut / 上键 (Ctrl +): ',
        `<select id="set-scrollKeyTop" style="width:120px;${inputStyle}">`,
          TOP_KEY_OPTIONS.map(function (key) {
            return `<option value="${key}"${config.scrollKeys.top === key ? ' selected' : ''}>${key}</option>`;
          }).join(''),
        '</select>',
      '</label><br><br>',

      '<label>Bottom shortcut / 下键 (Ctrl +): ',
        `<select id="set-scrollKeyBottom" style="width:120px;${inputStyle}">`,
          BOTTOM_KEY_OPTIONS.map(function (key) {
            return `<option value="${key}"${config.scrollKeys.bottom === key ? ' selected' : ''}>${key}</option>`;
          }).join(''),
        '</select>',
      '</label>',
      `<p style="margin:6px 0 14px;font-size:12px;color:${theme.muted}">Note: Ctrl+W / Ctrl+S may be intercepted by the browser. Arrow keys, PageUp/Down, or K/J are recommended.<br>提示：部分浏览器会强制拦截 Ctrl+W（关闭标签页）或 Ctrl+S（保存网页），建议使用方向键、PageUp/Down 或 K/J。</p>`,

      `<label><input type="checkbox" id="set-keyEnabled"${config.keyEnabled ? ' checked' : ''}> Enable shortcut / 启用快捷键</label><br><br>`,

      `<label><input type="checkbox" id="set-darkMode"${config.darkMode ? ' checked' : ''}> Force dark button theme / 强制深色主题</label>`,

      '</div>'
    ].join('');
  }

  /**
   * 从已打开的设置弹窗中读取每个字段、校验后写入 config。
   * Read every field from the open settings dialog, validate, and write to config.
   */
  function applySettingsFromDialog(popup) {
    var field = function (id) { return popup.querySelector('#' + id); };

    config.iconSize       = clamp(field('set-iconSize').value,   14, 48,  defaultConfig.iconSize);
    config.iconStyle      = ICON_STYLE_ORDER.includes(field('set-iconStyle').value) ? field('set-iconStyle').value : 'outline';
    config.iconScale      = clamp(field('set-iconScale').value,  40, 75,  defaultConfig.iconScale);
    config.iconStroke     = clamp(field('set-iconStroke').value,  1,  4,  defaultConfig.iconStroke);
    config.iconGap        = clamp(field('set-iconGap').value,     4, 20,  defaultConfig.iconGap);
    config.borderRadius   = clamp(field('set-radius').value,      0, 24,  defaultConfig.borderRadius);
    config.panelOpacity   = clamp(field('set-opacity').value,    20, 100, defaultConfig.panelOpacity);
    config.lightColor     = sanitizeColor(field('set-lightColor').value,    defaultConfig.lightColor);
    config.darkColor      = sanitizeColor(field('set-darkColor').value,     defaultConfig.darkColor);
    config.settingsColor  = sanitizeColor(field('set-settingsColor').value, defaultConfig.settingsColor);
    config.autoShow       = field('set-autoShow').checked;
    config.keyEnabled     = field('set-keyEnabled').checked;
    config.darkMode       = field('set-darkMode').checked;
    // 快捷键必须在允许列表中，否则回退默认值。
    // Shortcut keys must be in the allowed lists, otherwise fall back to defaults.
    config.scrollKeys.top = TOP_KEY_OPTIONS.includes(field('set-scrollKeyTop').value)
      ? field('set-scrollKeyTop').value : defaultConfig.scrollKeys.top;
    config.scrollKeys.bottom = BOTTOM_KEY_OPTIONS.includes(field('set-scrollKeyBottom').value)
      ? field('set-scrollKeyBottom').value : defaultConfig.scrollKeys.bottom;
    saveConfig();
  }


  /* ---- 原生设置对话框 / NATIVE SETTINGS DIALOG ---- */

  function openSettings() {
    var existingDialog = document.getElementById('scroll-helper-settings-dialog');
    if (existingDialog) return;

    var isDark = shouldUseDarkMode();
    var theme = getDialogTheme(isDark);

    var colorPresets = {
      Blue:   { light: '#007BFF', dark: '#444444', settings: '#FFB800' },
      Green:  { light: '#28A745', dark: '#2D5016', settings: '#FFD700' },
      Purple: { light: '#6F42C1', dark: '#3D1E5C', settings: '#FF6B9D' },
      Red:    { light: '#DC3545', dark: '#721C24', settings: '#FFA500' },
      Gray:   { light: '#495057', dark: '#212529', settings: '#6C757D' }
    };

    var cancelBtnStyle = `padding:7px 14px;background:${theme.btnBg};color:${theme.text};border:1px solid ${theme.btnBorder};border-radius:6px;cursor:pointer;font-size:13px`;
    var saveBtnStyle = `padding:7px 16px;background:${theme.primaryBg};color:${theme.primaryText};border:1px solid transparent;border-radius:6px;cursor:pointer;font-size:13px;font-weight:600`;

    var dialog = document.createElement('dialog');
    dialog.id = 'scroll-helper-settings-dialog';
    dialog.setAttribute('aria-label', 'Scroll helper settings / 滚动助手设置');
    dialog.innerHTML = [
      '<div style="padding:20px;min-width:min(420px,calc(100vw - 48px));max-width:calc(100vw - 48px);box-sizing:border-box">',
        '<h2 style="margin:0 0 16px;font-size:18px;font-weight:600">Scroll helper settings / 滚动助手设置</h2>',
        buildSettingsHtml(colorPresets, theme),
        '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:18px">',
          `<button type="button" id="scroll-helper-cancel" style="${cancelBtnStyle}">Cancel / 取消</button>`,
          `<button type="button" id="scroll-helper-save" style="${saveBtnStyle}">Save / 保存</button>`,
        '</div>',
      '</div>'
    ].join('');
    Object.assign(dialog.style, {
      border: isDark ? '1px solid #30363d' : '0',
      borderRadius: '10px',
      padding: '0',
      color: theme.text,
      background: theme.bg,
      colorScheme: isDark ? 'dark' : 'light',
      boxShadow: '0 12px 36px rgba(0,0,0,.38)'
    });

    var closeDialog = function () {
      if (dialog.open && typeof dialog.close === 'function') dialog.close();
      dialog.remove();
    };

    dialog.querySelectorAll('.scroll-helper-preset').forEach(function (btn) {
      btn.addEventListener('click', function () {
        dialog.querySelector('#set-lightColor').value = btn.dataset.light;
        dialog.querySelector('#set-darkColor').value = btn.dataset.dark;
        dialog.querySelector('#set-settingsColor').value = btn.dataset.settings;
      });
    });
    dialog.querySelector('#scroll-helper-cancel').addEventListener('click', closeDialog);
    dialog.querySelector('#scroll-helper-save').addEventListener('click', function () {
      applySettingsFromDialog(dialog);
      closeDialog();
      render();
    });

    // 点击外部遮罩关闭弹窗。
    // Close dialog when clicking on the backdrop outside the inner container.
    dialog.addEventListener('click', function (event) {
      if (event.target === dialog) closeDialog();
    });
    dialog.addEventListener('cancel', function () { dialog.remove(); });

    document.body.appendChild(dialog);
    if (typeof dialog.showModal === 'function') {
      dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
      dialog.style.position = 'fixed';
      dialog.style.zIndex = '2147483647';
      dialog.style.top = '50%';
      dialog.style.left = '50%';
      dialog.style.transform = 'translate(-50%, -50%)';
    }
  }


  /*
   * 12. Tampermonkey 扩展菜单 / TAMPERMONKEY MENU
   */

  function registerMenuCommands() {
    if (typeof GM_registerMenuCommand !== 'function') return;

    GM_registerMenuCommand('⚙️ 打开滚动助手设置', openSettings);

    GM_registerMenuCommand('⚙️ 切换自动显示', function () {
      config.autoShow = !config.autoShow;
      saveConfig();
      render();
    });

    GM_registerMenuCommand('⚙️ 切换快捷键', function () {
      config.keyEnabled = !config.keyEnabled;
      saveConfig();
      render();
    });

    GM_registerMenuCommand('⚙️ 重置面板位置', function () {
      config.iconPos = { ...defaultConfig.iconPos };
      saveConfig();
      render();
    });

    GM_registerMenuCommand('⚙️ 恢复默认设置', function () {
      Object.assign(config, mergeConfig({}));
      saveConfig();
      render();
    });
  }


  /*
   * 13. 键盘快捷键 / KEYBOARD SHORTCUTS
   */

  function bindShortcuts() {
    if (!config.keyEnabled) return;

    state.keydownHandler = function (event) {
      // 必须按下 Ctrl，且未同时按下 Alt / Meta。
      // Require Ctrl without Alt or Meta modifiers.
      if (!event.ctrlKey || event.altKey || event.metaKey) return;

      // 当目标键不是大写字母时，忽略带 Shift 的组合（避免干扰 Ctrl+Shift+方向键选字）。
      // Ignore Shift combos unless matching an uppercase letter shortcut.
      if (event.shiftKey && !/^[A-Z]$/.test(event.key)) return;

      var target = event.target;
      if (target && (target.isContentEditable ||
          /^(input|textarea|select)$/i.test(target.tagName))) {
        return;
      }

      if (event.key === config.scrollKeys.top) {
        event.preventDefault();
        scrollToTop();
      } else if (event.key === config.scrollKeys.bottom) {
        event.preventDefault();
        scrollToBottom();
      }
    };

    document.addEventListener('keydown', state.keydownHandler);
  }


  /*
   * 14. 面板创建 / PANEL CREATION
   */

  function createPanel() {
    var existingPanel = document.getElementById(PANEL_ID);
    if (existingPanel) existingPanel.remove();

    var panel = document.createElement('div');
    panel.id = PANEL_ID;

    var initialPos = getClampedPos();

    Object.assign(panel.style, {
      position: 'fixed',
      right: `${initialPos.right}px`,
      bottom: `${initialPos.bottom}px`,
      display: 'flex',
      flexDirection: 'column',
      gap: `${config.iconGap}px`,
      padding: '4px',
      zIndex: '2147483646',
      opacity: String(config.panelOpacity / 100),
      cursor: 'move',
      touchAction: 'none'
    });

    panel.appendChild(createButton('scroll-top',      'top',      'Scroll to top / 滚动到顶部',    scrollToTop));
    panel.appendChild(createButton('scroll-mid',      'middle',   'Scroll to middle / 滚动到中间', scrollToMiddle));
    panel.appendChild(createButton('scroll-bottom',   'bottom',   'Scroll to bottom / 滚动到底部', scrollToBottom));
    panel.appendChild(createButton(
      'scroll-settings', 'settings',
      'Open settings (right-click or long-press to cycle icon style) / 打开设置（右键或长按切换图标风格）',
      openSettings
    ));

    document.body.appendChild(panel);
    state.panel = panel;

    // 挂载后用实测尺寸重新计算显示位置，但不篡改原始 config.iconPos。
    // Recalculate display position with measured dimensions, without mutating config.iconPos.
    var finalPos = getClampedPos();
    panel.style.right  = `${finalPos.right}px`;
    panel.style.bottom = `${finalPos.bottom}px`;
  }


  /*
   * 15. RENDER——重建 UI 的唯一入口
   */

  function render() {
    destroyPanel();
    createPanel();
    bindDrag();
    bindScrollVisibility();
    bindShortcuts();

    state.mediaHandler = function () {
      if (!config.darkMode) render();
    };
    prefersDarkScheme.addEventListener('change', state.mediaHandler);
  }


  /*
   * 16. 启动 / BOOTSTRAP
   */

  function init() {
    if (!document.body) return;
    registerMenuCommands();
    render();
  }

  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();
