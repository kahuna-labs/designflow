import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "../apps/web/src/App";

interface ObservedRegistrationRequest {
  method: string;
  path: string;
  status: number;
  requestBody: string;
  responseBody: string;
  credentials: RequestCredentials | undefined;
}

declare global {
  interface Window {
    __uc1Requests: ObservedRegistrationRequest[];
  }
}

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function waitFor(
  predicate: () => boolean,
  description: string,
): Promise<void> {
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

function input(type: "email" | "password"): HTMLInputElement {
  const match = document.querySelector<HTMLInputElement>(`input[type="${type}"]`);
  check(match !== null, `Missing ${type} input.`);
  return match;
}

function setInputValue(
  target: HTMLInputElement,
  value: string,
): void {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set;
  check(setter !== undefined, "The browser input value setter is unavailable.");
  setter.call(target, value);
  target.dispatchEvent(new Event("input", { bubbles: true }));
  target.dispatchEvent(new Event("change", { bubbles: true }));
}

function registrations(): ObservedRegistrationRequest[] {
  return window.__uc1Requests.filter(
    (request) => request.path === "/api/accounts",
  );
}

async function runUC1(): Promise<void> {
  const report = document.querySelector<HTMLPreElement>("#uc1-result");
  check(report !== null, "The UC-1 result marker is missing.");

  const browserFetch = window.fetch.bind(window);
  window.__uc1Requests = [];
  // Observe real browser requests while delegating unchanged to Vite and Fastify.
  window.fetch = async (inputValue, init) => {
    const url = inputValue instanceof Request
      ? inputValue.url
      : String(inputValue);
    const method = (
      init?.method ?? (inputValue instanceof Request ? inputValue.method : "GET")
    ).toUpperCase();
    const path = new URL(url, window.location.href).pathname;
    const response = await browserFetch(inputValue, init);
    if (path.startsWith("/api/auth/" ) || path === "/api/accounts") {
      window.__uc1Requests.push({
        method,
        path,
        status: response.status,
        requestBody:
          path === "/api/accounts" && typeof init?.body === "string"
            ? init.body
            : "",
        responseBody: await response.clone().text(),
        credentials: init?.credentials,
      });
    }
    return response;
  };

  createRoot(document.querySelector("#root")!).render(React.createElement(App));

  await waitFor(
    () => [...document.querySelectorAll("button")].some(
      (candidate) => candidate.textContent?.trim() === "Create account",
    ),
    "the public account registration form",
  );
  const initialSessionRequests = window.__uc1Requests.filter(
    (request) => request.method === "GET" && request.path === "/api/auth/session",
  );
  check(
    initialSessionRequests.length === 1 &&
      initialSessionRequests[0]?.responseBody === "{",
    "The startup fixture did not produce one malformed current-session response.",
  );
  check(
    document.querySelector("#root")?.textContent?.includes(
      "current_session_resolution_failed",
    ) === true && document.querySelector("#root")?.textContent?.includes("reference ") === true,
    "A malformed current-session response did not produce contextual feedback.",
  );
  button("Retry session").click();
  await waitFor(
    () => document.querySelector("#root")?.textContent?.includes(
      "No authenticated session is active.",
    ) === true,
    "the authoritative unauthenticated result after retry",
  );
  const retriedSessionRequests = window.__uc1Requests.filter(
    (request) => request.method === "GET" && request.path === "/api/auth/session",
  );
  check(retriedSessionRequests.length === 2, "Retry did not issue one new current-session request.");
  check(
    retriedSessionRequests[1]?.status === 200 &&
      JSON.parse(retriedSessionRequests[1].responseBody).kind === "no_authenticated_principal",
    "Retry did not reconcile the authoritative unauthenticated result.",
  );

  button("Create account").click();
  await waitFor(
    () =>
      document.querySelector("#root")?.textContent?.includes("Enter an email address.") === true &&
      document.querySelector("#root")?.textContent?.includes("Enter a password.") === true,
    "correctable local validation feedback for empty credentials",
  );
  check(registrations().length === 0, "Invalid empty fields sent a registration request.");

  const email = "  Alice.Example@Example.Test  ";
  const password = "registration test password";
  setInputValue(input("email"), email);
  setInputValue(input("password"), password);
  const emailDraft = input("email").value;
  const passwordDraft = input("password").value;
  button("Create account").click();

  await waitFor(
    () => document.querySelector("#root")?.textContent?.includes(
      "Account created. You can now sign in.",
    ) === true,
    "successful account registration feedback",
  );
  const successfulRequests = registrations();
  check(successfulRequests.length === 1, "Registration did not send exactly one request.");
  check(successfulRequests[0].method === "POST", "Registration did not use POST.");
  check(successfulRequests[0].status === 201, "Registration did not return HTTP 201.");
  check(successfulRequests[0].responseBody === "", "Registration success was not a no-body response.");
  check(successfulRequests[0].credentials === "include", "Registration did not use credentialed HTTP transport.");
  const postedCredentials = JSON.parse(successfulRequests[0].requestBody) as Record<
    string,
    unknown
  >;
  check(
    Object.keys(postedCredentials).sort().join(",") === "email,password",
    "Registration did not send exactly the email and password fields.",
  );
  check(postedCredentials.email === emailDraft, "Registration changed the email draft in transit.");
  check(postedCredentials.password === passwordDraft, "Registration changed the password draft in transit.");
  check(input("email").value === emailDraft, "Registration success unexpectedly cleared the email draft.");
  check(input("password").value === passwordDraft, "Registration success unexpectedly cleared the password draft.");

  const sessionRequestCount = window.__uc1Requests.filter(
    (request) => request.path === "/api/auth/session",
  ).length;
  setInputValue(input("email"), " ALICE.EXAMPLE@EXAMPLE.TEST ");
  const duplicateEmailDraft = input("email").value;
  button("Create account").click();

  await waitFor(
    () => document.querySelector("#root")?.textContent?.includes(
      "An account with this email already exists.",
    ) === true,
    "the duplicate normalized email error",
  );
  const allRegistrations = registrations();
  check(allRegistrations.length === 2, "Duplicate registration did not send one guarded request.");
  check(allRegistrations[1].status === 409, "Duplicate normalized email did not return HTTP 409.");
  const duplicateBody = JSON.parse(allRegistrations[1].responseBody) as {
    code: string;
    message: string;
    correlationId: string;
  };
  check(duplicateBody.code === "email_already_registered", "Duplicate registration returned the wrong error code.");
  check(duplicateBody.correlationId.length > 0, "Duplicate registration omitted its correlation ID.");
  check(
    !document.querySelector("#root")?.textContent?.includes(password),
    "Registration feedback exposed the password.",
  );
  check(input("email").value === duplicateEmailDraft, "Duplicate failure discarded the corrected email draft.");
  check(input("password").value === passwordDraft, "Duplicate failure discarded the password draft.");
  check(
    window.__uc1Requests.filter((request) => request.path === "/api/auth/session").length === sessionRequestCount,
    "Registration attempted to establish or resolve a session.",
  );
  check(
    !window.__uc1Requests.some(
      (request) => request.method === "POST" && request.path === "/api/auth/sign-in",
    ),
    "Registration attempted sign-in.",
  );
  check(window.location.pathname === "/__uc1_test__", "Registration navigated away from the public entry.");

  report.dataset.status = "passed";
  report.textContent = "PASS UC-1 startup recovery, registration form, request contract, and duplicate feedback";
}

void runUC1().catch((error: unknown) => {
  const report = document.querySelector<HTMLPreElement>("#uc1-result");
  if (report !== null) {
    const observed = window.__uc1Requests?.map(({ method, path, status }) => ({
      method,
      path,
      status,
    }));
    report.dataset.status = "failed";
    report.textContent = `${error instanceof Error ? error.stack ?? error.message : String(error)}\nObserved authentication requests: ${JSON.stringify(observed)}\nVisible text: ${document.querySelector("#root")?.textContent?.slice(-1200)}`;
  }
});
