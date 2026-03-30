export function createMonitorDataClient(base) {
  async function fetchJson(path) {
    const response = await fetch(base + path, { credentials: "same-origin" });
    if (!response.ok) {
      const text = await response.text();
      throw new Error(path + ": " + response.status + " " + text);
    }
    return response.json();
  }

  async function postJson(path, body) {
    const response = await fetch(base + path, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const text = await response.text();
      throw new Error(path + ": " + response.status + " " + text);
    }
    return response.json();
  }

  async function fetchText(path) {
    const response = await fetch(base + path, { credentials: "same-origin" });
    if (!response.ok) {
      const text = await response.text();
      throw new Error(path + ": " + response.status + " " + text);
    }
    return response.text();
  }

  return { fetchJson, postJson, fetchText };
}
