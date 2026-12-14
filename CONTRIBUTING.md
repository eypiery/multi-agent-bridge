# First issue — Verify both adapters on Windows

Take ownership of the Windows integration test. Use a temporary folder with spaces and Turkish characters, a clean Node.js installation and your own provider accounts.

- Record Windows, Node, Codex and Antigravity versions. Run npm test and retain the summary.
- Add a disposable README with a distinctive test phrase. Ask Codex to identify it. Give Gemini a short synthetic excerpt and verify that a result is returned.
- Check status and cancellation during concurrent jobs. Record any remaining processes and the expected versus observed state.
- Add an automated regression test for an observed incompatibility or an opt-in live smoke test that is off by default. Keep normal npm test offline.
- Submit a pull request with setup notes, test commands and redacted results. Report unavailable providers explicitly. Never commit account files, tokens or real project logs.

Reviewers should reproduce results and check permission boundaries before merging. Track follow-up compatibility reports in issues and verify fixes against new CLI versions.
