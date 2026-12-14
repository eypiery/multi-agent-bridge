# Multi-Agent Bridge

Give an MCP client two independent reviewers. Start a Codex review of a local project and ask Gemini via Antigravity to critique an excerpt in parallel. Poll either job while the other runs. This experimental release uses Node.js 22+ and built-in modules only.

## Try it offline

Run `npm test` from the extracted directory. The tests launch the server over stdio with simulated CLIs. No sign-in, API keys or package installation are needed for tests.

## Connect a client

Install and sign in to the provider CLIs you want to use. Verify the executables locally with `codex exec --help` and `agy --help`. Gemini here uses Antigravity's `agy`, not the separate Gemini CLI. Copy the entry in `mcp.example.json` into your MCP client settings, substituting absolute paths. On Windows use forward slashes such as `D:/work/demo`. For an npm installation of Codex, point CODEX_BIN at its actual codex.js entry or a native executable. Shell wrappers such as .cmd are unsupported. Omit the unused provider's BIN variable to disable its execution. Optional CODEX_MODEL and AGY_MODEL override CLI defaults.

Start a new MCP session and check tools/list for eight tools. Try this with a disposable project and no secrets.

1. Call `codex_start` with `{"cwd":"/work/demo","prompt":"Review the README for missing installation steps. Do not edit files."}`.
2. Call `gemini_start` with `{"cwd":"/work/demo","prompt":"What is missing from this setup guide? Install Node and run npm test."}`. Include relevant excerpts in the prompt. This adapter uses plan mode without auto-approval.
3. Use the returned `{"jobId":"…"}` with the corresponding `codex_status` or `gemini_status`. Retrieve the answer with the matching `_result` tool. Stop a job with `_cancel`.
4. Compare the findings with actual test results before making changes.

## Scope and limitations

- Trusted local clients and projects only. The server validates the initial real working directory under BRIDGE_ROOT. This check does not isolate the child process. Use a dedicated environment with minimal permissions. The CLI inherits environment variables and can contact its provider. Provider usage charges may apply.
- Codex requests read-only execution. Gemini passes the prompt as a command argument that may be visible to other local processes. Never send credentials or private data. Treat answers as untrusted text.
- Four concurrent jobs per process, 6,000 characters per prompt, 30-minute timeout. Results expire 15 minutes after exit or on server shutdown. Cancellation targets the direct child. A hard crash may leave temporary files.
- CLI integration is experimental. Tests simulate provider outputs. Live provider checks are tracked in CONTRIBUTING.md.

## License

Copyright 2026 Eyüp Ensar Belen. Distributed under GNU AGPL version 3 only. See LICENSE.
