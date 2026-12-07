export const APPEARANCE_UPDATED_EVENT = "flowforge:appearance-updated";
export function setAppearance(dark: boolean) {
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.classList.toggle("light", !dark);
  window.localStorage.setItem("flowforge-dark-mode", String(dark));
  window.dispatchEvent(new Event(APPEARANCE_UPDATED_EVENT));
}
