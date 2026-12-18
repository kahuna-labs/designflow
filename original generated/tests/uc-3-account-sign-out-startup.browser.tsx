import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "../apps/web/src/App";

interface UC3BrowserFixture {
  accountId: string;
}

interface ObservedAuthRequest {
  method: string;
  path: string;
  status: number;
  body: string;
}

declare global {
  interface Window {
    __uc3Fixture: UC3BrowserFixture;
    __uc3Requests: ObservedAuthRequest[];
  }
}

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function waitFor(predicate: () => boolean, description: string): Promise<void> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => window.setTimeout(resolve, 25));
  }
  throw new Error(`Timed out waiting for ${description}.`);
}

function button(label: string): HTMLButtonElement {
  const match = [...document.querySelectorAll("button")].find(
    (candidate) => candidate.textContent?.trim() === label,
  );
  check(match instanceof HTMLButtonElement, `Missing button: ${label}`);
  return match;
}

function setInputValue(type: "email" | "password", value: string): void {
  const target = document.querySelector<HTMLInputElement>(`input[type="${type}"]`);
  check(target !== null, `Missing ${type} input.`);
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set;
  check(setter !== undefined, "The browser input value setter is unavailable.");
  setter.call(target, value);
  target.dispatchEvent(new Event("input", { bubbles: true }));
  target.dispatchEvent(new Event("change", { bubbles: true }));
}

async function runUC3(): Promise<void> {
  const report = document.querySelector<HTMLPreElement>("#uc3-result");
  check(report !== null, "The UC-3 result marker is missing.");

  const browserFetch = window.fetch.bind(window);
  window.__uc3Requests = [];
  // Observe the real browser requests while delegating unchanged to Vite's proxy and Fastify.
  window.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    const response = await browserFetch(input, init);
    if (
      url.includes("/api/auth/sign-in") ||
      url.includes("/api/auth/sign-out") ||
      url.includes("/api/auth/session")
    ) {
      window.__uc3Requests.push({
        method,
        path: new URL(url, window.location.href).pathname,
        status: response.status,
        body: await response.clone().text(),
      });
    }
    return response;
  };

  createRoot(document.querySelector("#root")!).render(React.createElement(App));

  await waitFor(
    () => [...document.querySelectorAll("button")].some(
      (candidate) => candidate.textContent?.trim() === window.__uc3Fixture.accountId,
    ),
    "the authenticated AccountControl identity",
  );
  button(window.__uc3Fixture.accountId).click();
  await waitFor(
    () => [...document.querySelectorAll("button")].some(
      (candidate) => candidate.textContent?.trim() === "Sign out",
    ),
    "the AccountControl sign-out action",
  );
  button("Sign out").click();

  await waitFor(
    () =>
      [...document.querySelectorAll("button")].some(
        (candidate) => candidate.textContent?.trim() === "Sign in",
      ) && !document.querySelector("#root")?.textContent?.includes(window.__uc3Fixture.accountId),
    "the unauthenticated public surface with no signed-in account identity",
  );

  const signOutIndex = window.__uc3Requests.findIndex(
    (request) => request.method === "POST" && request.path === "/api/auth/sign-out",
  );
  check(signOutIndex >= 0, "AccountControl did not send POST /api/auth/sign-out.");
  const signOutRequest = window.__uc3Requests[signOutIndex];
  check(signOutRequest.status === 204, `Sign-out returned HTTP ${signOutRequest.status}.`);
  const resolution = window.__uc3Requests
    .slice(signOutIndex + 1)
    .find((request) => request.method === "GET" && request.path === "/api/auth/session");
  check(resolution !== undefined, "Sign-out did not resolve the current principal through the boundary.");
  check(resolution.status === 200, `Current-session resolution returned HTTP ${resolution.status}.`);
  check(
    JSON.stringify(JSON.parse(resolution.body)) === JSON.stringify({ kind: "no_authenticated_principal" }),
    `Current-session resolution returned ${resolution.body}.`,
  );

  setInputValue("email", "uc3.owner@example.test");
  setInputValue("password", "correct horse battery staple");
  button("Sign in").click();
  await waitFor(
    () => [...document.querySelectorAll("button")].some(
      (candidate) => candidate.textContent?.trim() === window.__uc3Fixture.accountId,
    ),
    "the authenticated shell after sign-in and current-session reconciliation",
  );
  check(
    [...document.querySelectorAll("button")].some(
      (candidate) => candidate.textContent?.trim() === "Documents",
    ),
    "The authenticated login did not enter the Documents workspace.",
  );

  const signInIndex = window.__uc3Requests.findIndex(
    (request) => request.method === "POST" && request.path === "/api/auth/sign-in",
  );
  check(signInIndex >= 0, "The public form did not send POST /api/auth/sign-in.");
  const signInRequest = window.__uc3Requests[signInIndex];
  check(signInRequest.status === 204, `Sign-in returned HTTP ${signInRequest.status}.`);
  const postSignInResolution = window.__uc3Requests
    .slice(signInIndex + 1)
    .find((request) => request.method === "GET" && request.path === "/api/auth/session");
  check(postSignInResolution !== undefined, "Sign-in did not resolve the current principal.");
  check(
    JSON.stringify(JSON.parse(postSignInResolution.body)) === JSON.stringify({
      kind: "authenticated",
      accountId: window.__uc3Fixture.accountId,
    }),
    `Sign-in current-session reconciliation returned ${postSignInResolution.body}.`,
  );

  report.dataset.status = "passed";
  report.textContent = "PASS UC-3 sign-out, login, and current-session projection";
}

void runUC3().catch((error: unknown) => {
  const report = document.querySelector<HTMLPreElement>("#uc3-result");
  if (report !== null) {
    report.dataset.status = "failed";
    report.textContent = `${error instanceof Error ? error.stack ?? error.message : String(error)}\nObserved auth requests: ${JSON.stringify(window.__uc3Requests)}\nVisible text: ${document.querySelector("#root")?.textContent?.slice(-1200)}`;
  }
});
