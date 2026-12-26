const { invoke } = window.__TAURI__.core;
const form = document.querySelector("form");
const fields = form.querySelector("fieldset");
const statusLine = document.querySelector("#status");
const busy = document.querySelector("#busy");
const retry = document.querySelector("#retry");
const submit = form.querySelector("button");
let bootstrap = false;

async function connect() {
  retry.hidden = form.hidden = true;
  busy.hidden = false;
  statusLine.textContent = "Connecting to the local backend…";
  try {
    bootstrap = await invoke("connect");
    fields.hidden = fields.disabled = !bootstrap;
    submit.textContent = bootstrap ? "Create account and sign in" : "Sign in";
    form.elements.password.autocomplete = bootstrap ? "new-password" : "current-password";
    statusLine.textContent = "Connected to 127.0.0.1";
    form.hidden = false;
    form.elements.userName.focus();
  } catch (error) {
    statusLine.textContent = String(error);
    retry.hidden = false;
  } finally {
    busy.hidden = true;
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (submit.disabled) return;
  submit.disabled = true;
  retry.hidden = true;
  busy.hidden = false;
  statusLine.textContent = "Signing in…";
  const credentials = Object.fromEntries(new FormData(form));
  form.elements.password.value = "";
  try {
    await invoke("launch", { credentials, bootstrap });
  } catch (error) {
    statusLine.textContent = String(error);
    retry.hidden = false;
    submit.disabled = false;
  } finally {
    busy.hidden = true;
  }
});
retry.addEventListener("click", connect);
connect();
