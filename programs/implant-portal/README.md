# Implant Planning Portal

A Hebrew, right-to-left web app (PWA) where partner clinics send implant-planning cases (CT scans, PDFs, photos) and Dr. Dudu Yagudayev sends back marked plans.

**Setup:** see [SETUP.md](SETUP.md).

## What's inside

| Area | Where |
| --- | --- |
| Login: phone SMS code or email link, no passwords | `src/pages/Login.tsx`, `FinishLogin.tsx` |
| Clinic invites with link + QR, roles (admin / clinic manager / clinic staff) | `src/pages/Join.tsx`, `src/components/InviteBox.tsx`, `Clinics.tsx`, `Team.tsx` |
| Case list / admin inbox with status tabs, search, unread markers | `src/pages/CaseList.tsx` |
| New case: patient name, jaw, FDI tooth chart, urgency, notes, imaging link | `src/pages/NewCase.tsx`, `src/components/ToothChart.tsx` |
| Uploads: chunked and auto-retrying, 3 in parallel, folder → ZIP in the browser, background progress tray, 2 GB/file | `src/lib/uploads.tsx`, `src/components/ui.tsx` |
| Case page: files, thread, status actions for each side | `src/pages/CasePage.tsx` |
| Planning tool (replaces Paint): PDF page → image, crop, thick implant lines, auto label, arrows, circles, text, move, undo/redo, brightness/contrast, export PNG | `src/components/Planner.tsx` |
| Saved reply snippets (admin) | `CasePage.tsx` → `adminSettings/snippets` |
| Printable treatment summary → Save as PDF | `src/pages/Summary.tsx` |
| Android "Share to app" from WhatsApp / Gallery | `public/share-target-sw.js`, `src/pages/Share.tsx` |
| Install banner (Android button, iPhone instructions) | `src/components/Layout.tsx` |
| Security rules (clinic isolation, invite-only join, append-only audit log) | `firestore.rules`, `storage.rules`, tests in `tests/` |
| Notifications: Telegram + email, never containing patient names | `functions/src/index.ts` |

## Case statuses
`new` → `received` (when you open it) → `in_planning` → `plan_ready` → `approved`.
Side loops: `waiting_info` (you asked for more) → `received`; `changes_requested` → back to planning.

## Privacy notes
- Patient first and last name are stored only in the case document. File names in storage are random IDs, and notifications carry only a case number.
- Files are read through the SDK with security rules on every read. No public download links are created.
- Every view, download, export and delete is written to `audit/` (admin-only, append-only).
- Retention: export the treatment summary (🖨️ on the case page). You can then delete large raw files with 🗑.
