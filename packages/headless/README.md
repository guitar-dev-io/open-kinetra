# Kinetra CLI and MCP server

[Kinetra](https://github.com/guitar-dev-io/open-kinetra) is an open-source 2D vector design and animation editor that AI
agents can drive. This package is its command line and MCP server, no window needed.

```bash
npx open-kinetra new hello.anima
npx open-kinetra run hello.anima node.add '{"type":"rect","props":{"width":200,"height":200,"fill":"#FF3B2E"}}'
npx open-kinetra export hello.anima hello.json   # Lottie; also .html .svg .png .mp4 .webm .mov .gif
npx open-kinetra guide                           # primer for agents
```

MCP server for Claude Code, and setup for Kiro:

```bash
claude mcp add kinetra-headless -- npx -y open-kinetra mcp
npx open-kinetra setup kiro
```

Installed globally (`npm i -g open-kinetra`) the command is `kinetra`. The npm package called `kinetra` is a different
project. Video and GIF export need [ffmpeg](https://ffmpeg.org).

MIT License. Based on RaveAnima by Dias Zhumagaliyev: https://dias.now
