/**
 * TurboWarp メディア拡張機能 - YouTube プロキシサーバー (Deno)
 *
 * 起動方法:
 *   deno run --allow-net --allow-run deno-yt-server.ts
 *
 * yt-dlp が PATH に必要です:
 *   pip install yt-dlp  または  brew install yt-dlp
 *
 * オプション: ポート番号を変えたい場合
 *   PORT=8888 deno run --allow-net --allow-run deno-yt-server.ts
 */

const PORT = Number(Deno.env.get("PORT") ?? "8080");

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

async function ytDlp(youtubeUrl: string, mode: "audio" | "video"): Promise<string> {
  // --get-url で直接ストリームURLを出力させる
  const args = ["yt-dlp", "--get-url", "--no-playlist", "--no-warnings"];

  if (mode === "audio") {
    // 音声のみ: m4a (itag=140) を優先
    args.push("-f", "bestaudio[ext=m4a]/bestaudio/best");
  } else {
    // 動画: 360p 以下で再生しやすい形式を選択
    args.push("-f", "best[height<=360]/best");
  }

  args.push("--", youtubeUrl);

  const cmd = new Deno.Command(args[0], {
    args: args.slice(1),
    stdout: "piped",
    stderr: "piped",
  });

  const { code, stdout, stderr } = await cmd.output();
  if (code !== 0) {
    const errMsg = new TextDecoder().decode(stderr).trim();
    throw new Error(errMsg || `yt-dlp exited with code ${code}`);
  }

  // 複数行が返る場合は最初の行を使う
  const url = new TextDecoder().decode(stdout).trim().split("\n")[0];
  if (!url || !url.startsWith("http")) {
    throw new Error("yt-dlp が有効なURLを返しませんでした");
  }
  return url;
}

async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);

  // CORS preflight
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  // ヘルスチェック
  if (url.pathname === "/api/healthz") {
    return json({ ok: true });
  }

  // YouTube プロキシ: GET /api/yt?url=...&mode=audio|video
  if (url.pathname === "/api/yt" && req.method === "GET") {
    const ytUrl = url.searchParams.get("url") ?? "";
    const mode = url.searchParams.get("mode") === "video" ? "video" : "audio";

    if (!ytUrl) return json({ error: "url パラメータが必要です" }, 400);

    // YouTubeのURLチェック (簡易)
    if (!/youtu\.?be/.test(ytUrl)) {
      return json({ error: "YouTube の URL を指定してください" }, 400);
    }

    try {
      const streamUrl = await ytDlp(ytUrl, mode);
      return json({ url: streamUrl });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error("[yt-dlp error]", msg);
      return json({ error: msg }, 500);
    }
  }

  return json({ error: "Not Found" }, 404);
}

console.log(`🦕 TurboWarp YouTube プロキシサーバー起動 → http://localhost:${PORT}`);
console.log(`   TurboWarpの拡張機能ブロックで:`);
console.log(`   「APIサーバーのURLを [http://localhost:${PORT}] に設定」`);
console.log(`   と入力してください。\n`);

Deno.serve({ port: PORT }, handler);
