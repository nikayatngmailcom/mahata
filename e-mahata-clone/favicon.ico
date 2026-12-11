<!doctype html>
<html lang="ar" translate="no">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>E-MAHATA - Naftal</title>
    <link rel="icon" type="image/png" href="/favicon.png" />
    <meta name="google" content="notranslate" />
    <!-- ✅ Preload critical assets -->
    <link rel="modulepreload" href="data:application/octet-stream;base64,aW1wb3J0IHsgU3RyaWN0TW9kZSB9IGZyb20gInJlYWN0IjsKaW1wb3J0IHsgY3JlYXRlUm9vdCB9IGZyb20gInJlYWN0LWRvbS9jbGllbnQiOwppbXBvcnQgIi4vaW5kZXguY3NzIjsKaW1wb3J0IHsgQXBwIH0gZnJvbSAiLi9BcHAiOwoKY3JlYXRlUm9vdChkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgicm9vdCIpISkucmVuZGVyKAogIDxTdHJpY3RNb2RlPgogICAgPEFwcCAvPgogIDwvU3RyaWN0TW9kZT4KKTsK" />
    <script type="module" crossorigin src="/assets/index-DJTuSPvB.js"></script>
    <link rel="modulepreload" crossorigin href="/assets/react-vendor-B8Yn3yZL.js">
    <link rel="modulepreload" crossorigin href="/assets/vendor-DxBMMAu-.js">
    <link rel="modulepreload" crossorigin href="/assets/i18n-SDH4AOSv.js">
    <link rel="modulepreload" crossorigin href="/assets/zustand-BOoii4Si.js">
    <link rel="modulepreload" crossorigin href="/assets/ui-utils-BNe0Xlio.js">
    <link rel="modulepreload" crossorigin href="/assets/lucide-BoTd2nrM.js">
    <link rel="stylesheet" crossorigin href="/assets/index-BRZWCqku.css">
  </head>
  <body translate="no">
    <!-- ✅ INSTANT LOADING SCREEN - Shows immediately, before React loads -->
    <style>
      #app-loader {
        position: fixed;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        background: #f9fafb;
        z-index: 9999;
        transition: opacity 0.4s ease-out;
      }

      #app-loader.loaded {
        opacity: 0;
        pointer-events: none;
      }

      .naftal-loader {
        text-align: center;
      }

      .tire-spinner {
        width: 64px;
        height: 64px;
        margin: 0 auto 20px;
        border: 4px solid #e5e7eb;
        border-top-color: #072f67;
        border-radius: 50%;
        animation: spin 0.8s linear infinite;
      }

      .loader-text {
        color: #072f67;
        font-family:
          system-ui,
          -apple-system,
          sans-serif;
        font-size: 14px;
        font-weight: 500;
      }

      @keyframes spin {
        to {
          transform: rotate(360deg);
        }
      }
    </style>

    <div id="app-loader">
      <div class="naftal-loader">
        <div class="tire-spinner"></div>
        <div class="loader-text">E-MAHATA Loading...</div>
      </div>
    </div>

    <div id="root"></div>

    <!-- ✅ Hide loader when React mounts -->
    <script>
      // Hide loader after a brief delay to ensure React has rendered
      window.addEventListener("load", function () {
        setTimeout(function () {
          var loader = document.getElementById("app-loader");
          if (loader) {
            loader.classList.add("loaded");
            // Remove from DOM after transition
            setTimeout(function () {
              loader.remove();
            }, 400);
          }
        }, 100);
      });
    </script>
  </body>
</html>
