// Minimal DIS headless writer custom widget
// - Fetches CSRF token via /api/v1/csrf with x-sap-sac-custom-auth
// - Sends JSON payload to /api/v1/dataimport/models/{modelId}/factData

(function () {
  "use strict";

  const template = document.createElement("template");
  template.innerHTML = `
    <style>
      :host {
        display: inline-block;
        font-family: Arial, sans-serif;
        font-size: 12px;
      }
      .container {
        border: 1px solid #ccc;
        padding: 4px;
        box-sizing: border-box;
      }
      button {
        padding: 4px 8px;
        font-size: 12px;
      }
      .status {
        margin-top: 4px;
        white-space: pre-wrap;
        max-height: 80px;
        overflow: auto;
      }
    </style>
    <div class="container">
      <button id="runBtn">Run DIS Push (test)</button>
      <div id="status" class="status"></div>
    </div>
  `;

  class DisHeadlessWriter extends HTMLElement {
    constructor() {
      super();
      this._shadowRoot = this.attachShadow({ mode: "open" });
      this._shadowRoot.appendChild(template.content.cloneNode(true));

      this._props = {
        apiUrl: "",
        modelId: "",
        chunkSize: 5000
      };

      this._runBtn = this._shadowRoot.getElementById("runBtn");
      this._statusEl = this._shadowRoot.getElementById("status");

      this._onRunClick = this._onRunClick.bind(this);
    }

    connectedCallback() {
      if (this._runBtn) {
        this._runBtn.addEventListener("click", this._onRunClick);
      }
    }

    disconnectedCallback() {
      if (this._runBtn) {
        this._runBtn.removeEventListener("click", this._onRunClick);
      }
    }

    // SAC custom widget lifecycle hooks
    onCustomWidgetBeforeUpdate(changedProperties) {
      this._props = Object.assign({}, this._props, changedProperties);
    }

    onCustomWidgetAfterUpdate() {
      // Could reflect props into UI if needed
    }

    onCustomWidgetDestroy() {
      // Cleanup if needed
    }

    // Methods exposed via main.json
    configureConnection(apiUrl, modelId, chunkSize) {
      if (apiUrl) {
        this._props.apiUrl = apiUrl;
        this._log(`apiUrl updated via script.`);
      }
      if (modelId) {
        this._props.modelId = modelId;
        this._log(`modelId updated via script.`);
      }
      if (chunkSize) {
        const parsed = Number(chunkSize);
        if (!Number.isNaN(parsed) && parsed > 0) {
          this._props.chunkSize = parsed;
          this._log(`chunkSize updated via script (${parsed}).`);
        }
      }
    }

    // Method exposed via main.json -> methods.generateAndUpload
      async generateAndUpload(version, year, baseValue) {
        try {
          this._log(`Starting DIS upload (version=${version}, year=${year}, baseValue=${baseValue})`);
  
          const rawApiUrl = (this._props.apiUrl || "").trim();
          const modelId = (this._props.modelId || "").trim();
          const chunkSize = Number(this._props.chunkSize) || 5000;
  
          const apiUrl = this._normalizeApiBase(rawApiUrl);
          if (!apiUrl || !modelId) {
            throw new Error("apiUrl and modelId properties must be set in the widget.");
          }
          if (rawApiUrl && rawApiUrl !== apiUrl) {
            this._log(`Normalized API URL to ${apiUrl}`);
          }

          await this._logModelMetadata(apiUrl, modelId);
  
          const csrfToken = await this._getCsrfToken(apiUrl);
          this._log("CSRF token fetched.");

        // For initial POC: generate a tiny static payload (3 rows) to verify DIS works.
        const payload = this._buildTestPayload(version, year, baseValue);

        // Simple (no chunking) for first POC; chunking helper is available if you expand later.
        const result = await this._postFactData(apiUrl, modelId, csrfToken, payload);
        this._log("DIS response:\n" + JSON.stringify(result, null, 2));

        this._emitUploadCompleted(true, "Upload completed successfully.");
      } catch (err) {
        const message = err && err.message ? err.message : String(err);
        this._log("ERROR: " + message);
        this._emitUploadCompleted(false, message);
        throw err;
      }
    }

    // Click handler for the button inside the widget itself
    async _onRunClick() {
      // For button-driven tests, call generateAndUpload with simple defaults
      await this.generateAndUpload("PLAN", "2025", 100);
    }

    _log(msg) {
      const ts = new Date().toISOString();
      if (this._statusEl) {
        this._statusEl.textContent += `[${ts}] ${msg}\n`;
      }
    }

    async _getCsrfToken(apiUrl) {
      const url = this._joinApiPath(apiUrl, "/api/v1/csrf");

      const response = await fetch(url, {
        method: "GET",
        headers: {
          "x-csrf-token": "fetch",
          "x-sap-sac-custom-auth": "true"
        },
        credentials: "include"
      });

      if (!response.ok) {
        throw new Error(`Failed to fetch CSRF token: ${response.status} ${response.statusText}`);
      }

      const token = response.headers.get("x-csrf-token");
      if (!token) {
        throw new Error("No x-csrf-token header returned from CSRF endpoint.");
      }
      return token;
    }

    async _postFactData(apiUrl, modelId, csrfToken, payload) {
      const url = this._joinApiPath(
        apiUrl,
        `/api/v1/dataimport/models/${encodeURIComponent(modelId)}/factData`
      );

      const response = await fetch(url, {
        method: "POST",
        headers: {
          "x-csrf-token": csrfToken,
          "x-sap-sac-custom-auth": "true",
          "Content-Type": "application/json"
        },
        body: JSON.stringify(payload),
        credentials: "include"
      });

      const text = await response.text();
      let json;
      try {
        json = text ? JSON.parse(text) : {};
      } catch (parseErr) {
        throw new Error(`DIS response is not valid JSON: ${text}`);
      }

      if (!response.ok) {
        const msg = json && json.error ? JSON.stringify(json.error) : text;
        throw new Error(`DIS POST failed: ${response.status} ${response.statusText} - ${msg}`);
      }

      return json;
    }

    async _logModelMetadata(apiUrl, modelId) {
      try {
        const url = this._joinApiPath(
          apiUrl,
          `/api/v1/dataimport/models/${encodeURIComponent(modelId)}`
        );
        this._log(`Probing model metadata: GET ${url}`);

        const response = await fetch(url, {
          method: "GET",
          headers: {
            "x-sap-sac-custom-auth": "true"
          },
          credentials: "include"
        });

        const text = await response.text();
        let json = null;
        try {
          json = text ? JSON.parse(text) : null;
        } catch (e) {
          // ignore parse error; we will just log the raw text
        }

        if (!response.ok) {
          this._log(
            `Model metadata GET failed: ${response.status} ${response.statusText} - ${text}`
          );
          return;
        }

        const dims = json && (json.dimensions || json.Dimensions || json.DIMENSIONS);
        const msrs =
          json &&
          (json.mainStructureMembers || json.measures || json.Measures || json.MEASURES);
        const dimKeys = dims ? Object.keys(dims) : [];
        const msrKeys = msrs ? Object.keys(msrs) : [];

        this._log(
          `Model metadata OK. Dimensions: [${dimKeys.join(
            ", "
          )}], Measures: [${msrKeys.join(", ")}]`
        );
      } catch (e) {
        this._log(`Model metadata probe failed: ${e && e.message ? e.message : String(e)}`);
      }
    }

    _normalizeApiBase(rawUrl) {
      if (!rawUrl) {
        return "";
      }
      let normalized = rawUrl.trim();
      if (!normalized) {
        return "";
      }
      normalized = normalized.replace(/\/+$/, "");

      const legacySuffix = /\/sap\/fpa\/ui\/tenants\/[^/]+\/services$/i;
      if (legacySuffix.test(normalized)) {
        normalized = normalized.replace(legacySuffix, "");
      }
      return normalized;
    }

    _joinApiPath(baseUrl, path) {
      const trimmed = (baseUrl || "").replace(/\/+$/, "");
      return trimmed + path;
    }

    // Very small test payload for POC.
    // Adjust Mapping/Data to match your model's technical dimension IDs.
    _buildTestPayload(version, year, baseValue) {
      // IMPORTANT: Replace these with the actual technical names in your SAC model:
      const mapping = {
        "Version_Column": "Version",
        "Account_Column": "Account",
        "Time_Column": "Date",
        "Value_Column": "Value"
      };

      // Example: 3 rows into a single account and 3 periods
      const data = [
        {
          "Version_Column": version,
          "Account_Column": "TEST_ACCOUNT",
          "Time_Column": `${year}01`,
          "Value_Column": baseValue
        },
        {
          "Version_Column": version,
          "Account_Column": "TEST_ACCOUNT",
          "Time_Column": `${year}02`,
          "Value_Column": baseValue
        },
        {
          "Version_Column": version,
          "Account_Column": "TEST_ACCOUNT",
          "Time_Column": `${year}03`,
          "Value_Column": baseValue
        }
      ];

      return {
        Mapping: mapping,
        Data: data
      };
    }

    _emitUploadCompleted(success, message) {
      // This event is declared in main.json as "uploadCompleted"
      const evt = new CustomEvent("uploadCompleted", {
        detail: {
          success: !!success,
          message: message || ""
        },
        bubbles: true,
        composed: true
      });
      this.dispatchEvent(evt);
    }
  }

  customElements.define("dis-headless-writer", DisHeadlessWriter);
})();
