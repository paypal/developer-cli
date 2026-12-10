import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { NextFunction, Request, Response } from "express";

import { isWebhookDevelopmentModeEnabled } from "./environment.js";

export interface WebhookAssistantPageOptions {
  /** Folder the pages are served from. */
  clientDirectory: string;
  /** URL of webhook-assistant.js. */
  scriptUrl: string;
  /** The inbox's event list, `{apiBasePath}/webhooks/events`. */
  endpoint: string;
}

// In dev mode, adds the webhook inbox to every page in clientDirectory, so the
// pages themselves don't change. Mount it at the path the pages are served
// at, ahead of the static middleware, which serves everything else as before.
export function createWebhookAssistantPageHandler({
  clientDirectory,
  scriptUrl,
  endpoint,
}: WebhookAssistantPageOptions) {
  const directory = path.resolve(clientDirectory);
  const tags = `<script type="module" src="${escapeAttribute(scriptUrl)}"></script>
<paypal-webhook-assistant endpoint="${escapeAttribute(endpoint)}"></paypal-webhook-assistant>
`;
  let checkedDirectory = false;

  return async function webhookAssistantPageHandler(
    request: Request,
    response: Response,
    next: NextFunction,
  ) {
    if (request.method !== "GET" || !isWebhookDevelopmentModeEnabled()) {
      next();
      return;
    }
    if (!checkedDirectory) {
      checkedDirectory = true;
      if (!existsSync(directory)) {
        console.warn(
          `Webhook inbox: ${directory} doesn't exist, so no page shows the inbox. Set clientDirectory to the folder your pages are served from.`,
        );
      }
    }

    const html = await readPage(directory, request.path);
    if (html === undefined) {
      next();
      return;
    }
    // HTML tags aren't case-sensitive, so </BODY> counts too. Fold ASCII only:
    // toLowerCase() can change the length ("İ" becomes two characters), which
    // would shift the offset into the original page
    const bodyEnd = html
      .replace(/[A-Z]/g, (character) => character.toLowerCase())
      .lastIndexOf("</body>");
    // a page with no </body> gets the tags at the end; browsers put them in
    // the body
    const page =
      bodyEnd === -1
        ? html + tags
        : html.slice(0, bodyEnd) + tags + html.slice(bodyEnd);
    response.type("html").send(page);
  };
}

async function readPage(
  directory: string,
  requestPath: string,
): Promise<string | undefined> {
  // express.static decodes the path before looking up files, so decode it the
  // same way (e.g. "my%20page.html"); the checks below run on the decoded path
  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(requestPath);
  } catch {
    return undefined;
  }
  // express.static serves index.html for a folder path
  const pagePath = decodedPath.endsWith("/")
    ? `${decodedPath}index.html`
    : decodedPath;
  // express.static ignores dotfiles; this also rules out ".." (and "%2e%2e").
  // Split on both separators: on Windows a decoded "\" (from "%5c") is one too
  if (
    !pagePath.toLowerCase().endsWith(".html") ||
    pagePath.split(/[\\/]/).some((segment) => segment.startsWith("."))
  ) {
    return undefined;
  }

  const pageFile = path.join(directory, pagePath);
  // never read outside the client directory
  if (!pageFile.startsWith(directory + path.sep)) {
    return undefined;
  }

  try {
    return await readFile(pageFile, "utf8");
  } catch {
    return undefined;
  }
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
}
