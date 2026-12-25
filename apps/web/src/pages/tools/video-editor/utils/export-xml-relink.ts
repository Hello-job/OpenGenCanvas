// 网页导出时不知道解压目录。只在本地打开时，按页面位置生成使用绝对文件 URL 的副本。
export function relinkPage(xml: string) {
  const data = JSON.stringify(xml).replaceAll('<', '\\u003c')
  return `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'">
<meta name="color-scheme" content="dark">
<title>timeline-local.xml</title>
<style>
body { display:grid; place-items:center; min-height:100vh; margin:0; font:14px/1.5 system-ui,sans-serif }
a { color:CanvasText; padding:12px; text-underline-offset:4px }
a:hover, a:focus-visible { text-decoration-thickness:2px }
a:active { opacity:.8 }
</style>
<a href="README.txt" id="readme">README.txt</a>
<a download="timeline-local.xml" hidden>timeline-local.xml</a>
<script type="application/json" id="timeline">${data}</script>
<script>
if (location.protocol === "file:") {
  const xml = JSON.parse(document.getElementById("timeline").textContent);
  const local = xml.replace(/<pathurl>([^<]+)<\\/pathurl>/g, (_, path) => {
    const url = new URL(path, location.href).href.replaceAll("&", "&amp;");
    return "<pathurl>" + url + "</pathurl>";
  });
  const link = document.querySelector("a[download]");
  link.href = URL.createObjectURL(new Blob([local], {type: "application/xml"}));
  document.getElementById("readme").hidden = true;
  link.hidden = false;
}
</script>`
}
