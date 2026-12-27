# Changelog

## 0.3.1

- Runs on DSH 0.4 as well: `engines.dsh` now ends below 0.5.0 (it ended below 0.4.0, which made DSH 0.4 refuse the plugin). Checked on 0.4.0-rc.1.
- The colours for "in control" are DSH's own warning colour; the name used before does not exist, so they always fell back to a fixed one.

## 0.3.0

- Runs on DSH 0.3 as well as 0.2.2. DSH 0.3 checks the sign-in itself and hands each route the signed-in Peer; `connection.admit` no longer works there, so every page request answered 400 and the sockets were refused. The page and both sockets now take the Peer DSH passes and stay owner-only On DSH 0.3 a cross-site navigation is refused by DSH itself before the plugin sees it, so the one-time reload for links opened from another site works on 0.2 only.

## 0.2.4

- Security: the `ws` dependency floor is now 8.23.0, which fixes a ping-flood memory exhaustion.

## 0.2.3

- The browser half registers under the package name `@soffits/dsh-desktop-view`. Since 0.2.1 it still used the old unscoped name, so the Web UI loader rejected it and showed "Failed to load plugins".

## 0.2.2

- The bundle's plugin row names the package `@soffits/dsh-desktop-view`. In 0.2.1 it named `dsh-desktop-view`, so a profile that had installed the scoped package still loaded an older unscoped copy.

## 0.2.1

- First npm release, as `@soffits/dsh-desktop-view` (`dsh plugin add @soffits/dsh-desktop-view`).
- `@deepseek-ai/schemastery` is a peer dependency, so an update never moves a private copy.
- On touch screens the header button, the Open full screen / Take control buttons and the full-screen viewer's buttons are 40-44px.
- The status bar (Watching / In control) can no longer be highlighted like selected page text.
- Giving control back wakes the agent only when it has to carry on: it is running, or the view came from its help link (`?help=1`); otherwise the note waits quietly. Taking control never starts a turn.
- Control notes show in the chat as a "Desktop control" row instead of the generic "Execution requested", and are shorter.
- Hiding the Desktop tab (another sidebar tab, a collapsed sidebar, another session) no longer gives control back: the view and its control stay, and the stream pauses until the tab is shown again.

## 0.2.0

- Live desktop view from cua-spacesd, relayed through DSH's own web server and login, shown with Cua's own web viewer.
- Watch by default, with sound; Take control and Give back; control returns after `idleSeconds` without input or when the view closes. Enforced on the server with per-mode daemon tickets and allow-lists.
- While in control: mouse, keyboard and touch, clipboard both ways, file upload and download (`filesRoot`), display choice, scaling, microphone where supported.
- Desktop tab in the right sidebar, a session-header button with a tooltip like its neighbours', and a full-screen page at `/desktop-view/` with `?control=1`.
- Control state file for the agent, and notes to the session the view was opened from when control changes.
