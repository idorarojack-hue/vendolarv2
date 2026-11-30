import disableDevtool from 'disable-devtool';

/**
 * Inspect blocker: when the browser's developer tools are opened, the page is replaced with a
 * "restricted" screen. It deters casual copying; it cannot stop someone determined.
 *
 * Off on local development hosts, so building and debugging keep working. Add `?devtools_guard=1`
 * to a local URL to try it.
 */

const RESTRICTED_HTML = `
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Access Restricted | Vindolar</title>
  <style>
    * { box-sizing: border-box; margin: 0; }
    html, body { height: 100%; }
    body {
      display: flex; align-items: center; justify-content: center; padding: 24px 16px;
      font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; color: #f4f1f2;
      background: radial-gradient(circle at 50% 0%, #4a0f22 0%, #14070c 55%, #08090d 100%);
    }
    .card {
      width: 100%; max-width: 460px; padding: 36px 28px; text-align: center; border-radius: 20px;
      background: rgba(20, 8, 13, 0.85); border: 1px solid rgba(214, 59, 104, 0.35);
      box-shadow: 0 30px 80px rgba(0, 0, 0, 0.55), 0 0 60px rgba(160, 24, 64, 0.25);
    }
    .icon { display: block; width: 64px; height: 64px; margin: 0 auto 20px; }
    .tag {
      display: inline-block; padding: 6px 12px; margin-bottom: 18px; border-radius: 999px;
      font-size: 11px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase;
      color: #ff7aa0; background: rgba(214, 59, 104, 0.12); border: 1px solid rgba(214, 59, 104, 0.35);
    }
    h1 { font-size: 30px; line-height: 1.15; margin-bottom: 14px; }
    h1 span { color: #ff4d7d; }
    p { font-size: 15px; line-height: 1.6; color: #c9bcc1; margin-bottom: 26px; }
    button {
      padding: 12px 26px; border: 0; border-radius: 10px; cursor: pointer; font-size: 15px; font-weight: 700;
      color: #fff; background: #a3123f;
    }
    button:hover { background: #bd1a4c; }
  </style>
</head>
<body>
  <main class="card" role="alert">
    <img class="icon" src="/vindolar-icon.svg" alt="Vindolar" />
    <div class="tag">Access restricted</div>
    <h1>Developer tools <span>are blocked</span></h1>
    <p>Inspecting Vindolar is not allowed. Close the developer tools, then reload the page to continue.</p>
    <button type="button" onclick="location.reload()">Reload page</button>
  </main>
</body>`;

const isLocalHost = (host: string) =>
    host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.localhost');

export const startDevtoolsGuard = () => {
    if (typeof window === 'undefined') return;
    const forced = new URLSearchParams(window.location.search).get('devtools_guard') === '1';
    if (isLocalHost(window.location.hostname) && !forced) return;

    const { DetectorType } = disableDevtool;
    disableDevtool({
        // Every check except window size: that one also fires for people who zoom the page or have a
        // browser side panel open (Chrome side panel, Edge sidebar). The timing check still catches
        // developer tools whether they are docked or in their own window.
        detectors: [
            DetectorType.RegToString,
            DetectorType.DefineId,
            DetectorType.DateToString,
            DetectorType.FuncToString,
            DetectorType.Debugger,
            DetectorType.Performance,
            DetectorType.DebugLib,
        ],
        interval: 200,
        // Keep watching on phones too (the library stops there after a while by default).
        stopIntervalTime: 0x7fffffff,
        clearIntervalWhenDevOpenTrigger: true,
        clearLog: true,
        rewriteHTML: RESTRICTED_HTML,
        // Right-click, copy, cut, paste and text selection stay normal for users.
        disableMenu: false,
        disableSelect: false,
        disableInputSelect: false,
        disableCopy: false,
        disableCut: false,
        disablePaste: false,
        disableIframeParents: true,
    });
};
