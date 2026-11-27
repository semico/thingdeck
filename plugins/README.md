# Thing Deck Widget Plugins

A Thing Deck plugin is just a folder (or `.zip`) containing two files — **no build step required**:

```
my-plugin/
├── manifest.json   # Metadata + Studio auto-form fields
└── widget.js       # Standard browser ES Module
```

## Quick Start

1. Zip your plugin folder (`zip -r my-plugin.zip my-plugin/`)
2. Open **Thing Deck Studio** -> bottom library **🧩 插件** tab -> click **+ 安装插件 (.zip)**
3. Drag your plugin onto any grid slot on the Car Thing screen!

## `widget.js` SDK (`ctx`)

```js
export default {
  mount(el, ctx) {
    // ctx.config       -> Values configured in Studio inspector
    // ctx.label        -> Tile title
    // ctx.color        -> Tile base color
    // ctx.isWide       -> colSpan >= 2
    // ctx.isTall       -> rowSpan >= 2
    // ctx.stats        -> Live Mac CPU/RAM/Net/Battery
    // ctx.nowPlaying   -> Live Spotify/Apple Music track
    // ctx.weather      -> Live WeatherInfo
    // ctx.nextEvent    -> Next macOS Calendar event
    // ctx.frontmostApp -> Current macOS foreground app
    // ctx.shell(cmd)   -> Run a zsh command on Mac via USB/BT agent
    // ctx.fetch(url, opts) -> Proxy HTTP request via Mac (no CORS / works without Car Thing Wi-Fi)
    // ctx.trigger(action, label) -> Trigger any Thing Deck action

    el.innerHTML = `<div style="padding:12px;color:#fff">${ctx.config.text || "Hello!"}</div>`;

    return {
      update(nextCtx) {
        // Optional: called whenever live Mac feeds update
      },
      unmount() {
        // Optional: clear timers/listeners
      },
    };
  },
};
```
