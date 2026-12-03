# Veracode Scan – False Positives and Mitigated Items

This file lists items from the Veracode scan (report dated 02-Dec-2026) that are either false positives or cannot be removed completely. Each item explains why it is safe and what we did to reduce the risk.

---

## 1. PDF preview frame – CWE 80 (Basic XSS)

**File:** `frontend/src/mosaic/components/AttachmentRow.tsx` (PDF preview `<iframe>`, originally line 149)

**Why it may still be flagged:**
The scanner sees a value being passed to the `src` of an `<iframe>` and treats it as untrusted.

**Why it is safe:**
- The value is never typed in by a user and never comes from the server as a URL.
- The browser creates it using `URL.createObjectURL()` from a PDF file that the app has just downloaded from our own API. It always looks like `blob:https://<our-site>/<random-id>`.
- Before it is used, the app checks that the URL starts with `blob:` plus our own website address. Anything else is thrown away, so no outside link or `javascript:` link can ever reach the frame.
- The browser's built-in PDF viewer displays the file. Scripts inside a PDF are not run as part of our web page.
- The frame title is fixed text, not the file name.

**Conclusion:** No user-controlled data reaches the frame. This is a false positive.

---

## 2. API calls in the web front end – CWE 918 (Server-Side Request Forgery)

**Files:** `frontend/src/api/mosaic.ts`, `frontend/src/api/notifications.ts`

**Why it may still be flagged:**
The scanner sees an ID (for example a case number) being placed inside a request URL and treats it as a possible SSRF.

**Why it is safe:**
- This code runs in the user's web browser, not on our server. SSRF is about tricking a *server* into calling internal systems. A browser can only make the same calls the signed-in user could already make, so there is nothing extra to gain.
- Every request goes to our own API address, which is fixed in configuration. The shared API client refuses any request URL that tries to point at another website (for example `http://...` or `//...`).
- Before an ID is put in the URL, it is checked against the exact format our server uses (a 24-character database ID, a case number like `MOS-2026-00017`, or a draft ID). The ID is then rebuilt one character at a time from a fixed list of allowed letters and numbers. Anything else, such as `/`, `..` or `://`, is rejected and no request is sent.
- The server checks these IDs again and only returns records that belong to the user's own organization.

**Conclusion:** The destination of these requests cannot be changed by a user. This is a false positive.

---

## 3. Sending email through the Sterling email service – CWE 201 (Sensitive Information in Sent Data)

**File:** `backend/services/sterlingEmailService.js` (originally lines 116 and 374)

**Why it is flagged:**
The scanner sees the application send data to an outside address that comes from configuration (environment settings), and warns that sensitive data might be sent out.

**Why this is expected and safe:**
- This is the bank's own internal email service. Sending emails (for example sign-in codes and task notifications) is the whole purpose of this code, so data has to be sent to it.
- The service address is set by the operations team in server configuration. Users cannot change it.
- The code only accepts `https://` addresses. Plain `http://` is allowed only when an admin turns it on for an internal Sterling server address.
- Addresses with a username or password, a query string, or a fragment in them are rejected. No passwords, keys or tokens are put in the request.
- Only the sender, the recipient, the subject and the email body are sent. Sender addresses must be on a Sterling domain, and every recipient address is checked first.
- Line 374 is a health check. It only sends an empty `GET` request to see if the service is reachable. No user data is sent. The results shown on the admin screen are now fixed summaries; the detailed errors go to the server logs only.

**Conclusion:** Sending data to this service is intended. This is an unavoidable finding for any email integration and should be accepted as by design.

---

## 4. Session expiry time returned at sign-in – CWE 201 (only if still flagged)

**Files:** `backend/controllers/authController.js`, `backend/controllers/adAuthController.js`

**Why it may still be flagged:**
The sign-in response tells the browser how long the session lasts (`expiresInMs`), and the length is chosen in server configuration.

**Why it is safe:**
- The value is only a number of milliseconds, such as 8 hours. It is not a secret, a password or a key.
- The browser needs it to warn the user before they are signed out.
- The server now picks the value from a fixed list in the code (15 minutes up to 24 hours). The configuration only chooses which entry on the list is used, so no configuration text is ever sent to the browser.
- The session token itself is kept in a secure, `HttpOnly` cookie. It is never put in the response body.

**Conclusion:** No sensitive information is sent. This is a false positive.
