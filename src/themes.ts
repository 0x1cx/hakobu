// Every theme fills the same token names, so components only ever use var(--name).
// The hues double as the accents a theme offers. Where a theme has no hue for a slot, its nearest one is reused;
// where it has no secondary text tone, `muted` is its text mixed 75-80% into its background.

export const hues = ["violet", "pink", "cyan", "blue", "green", "yellow", "orange", "red"] as const;
export type Hue = (typeof hues)[number];
type Colors = Record<"bg" | "bg-deep" | "base" | "chip" | "text" | "muted" | "faint" | Hue, string>;

export const themes: Record<string, { name: string; colors: Colors }> = {
  // https://github.com/folke/tokyonight.nvim (night, with lighter muted, pink, blue and red of our own)
  "tokyo-night": { name: "tokyo night", colors: { bg: "#1a1b26", "bg-deep": "#0f0f1a", base: "#16162e", chip: "#24253a", text: "#c0caf5", muted: "#b4bce0", faint: "#565f89", violet: "#c4a7ff", pink: "#f7a8d0", cyan: "#7dcfff", blue: "#8fb3ff", green: "#9ece6a", yellow: "#e0af68", orange: "#ff9e64", red: "#ff8fa3" } },
  // https://github.com/folke/tokyonight.nvim/blob/main/lua/tokyonight/colors/storm.lua
  "tokyo-night-storm": { name: "tokyo night storm", colors: { bg: "#24283b", "bg-deep": "#1b1e2d", base: "#1f2335", chip: "#292e42", text: "#c0caf5", muted: "#a9b1d6", faint: "#737aa2", violet: "#bb9af7", pink: "#ff007c", cyan: "#7dcfff", blue: "#7aa2f7", green: "#9ece6a", yellow: "#e0af68", orange: "#ff9e64", red: "#f7768e" } },
  // https://github.com/catppuccin/palette/blob/main/palette.json
  "catppuccin-mocha": { name: "catppuccin mocha", colors: { bg: "#1e1e2e", "bg-deep": "#11111b", base: "#181825", chip: "#313244", text: "#cdd6f4", muted: "#bac2de", faint: "#6c7086", violet: "#cba6f7", pink: "#f5c2e7", cyan: "#89dceb", blue: "#89b4fa", green: "#a6e3a1", yellow: "#f9e2af", orange: "#fab387", red: "#f38ba8" } },
  // https://github.com/catppuccin/palette/blob/main/palette.json
  "catppuccin-macchiato": { name: "catppuccin macchiato", colors: { bg: "#24273a", "bg-deep": "#181926", base: "#1e2030", chip: "#363a4f", text: "#cad3f5", muted: "#b8c0e0", faint: "#6e738d", violet: "#c6a0f6", pink: "#f5bde6", cyan: "#91d7e3", blue: "#8aadf4", green: "#a6da95", yellow: "#eed49f", orange: "#f5a97f", red: "#ed8796" } },
  // https://github.com/catppuccin/palette/blob/main/palette.json
  "catppuccin-frappe": { name: "catppuccin frappé", colors: { bg: "#303446", "bg-deep": "#232634", base: "#292c3c", chip: "#414559", text: "#c6d0f5", muted: "#b5bfe2", faint: "#737994", violet: "#ca9ee6", pink: "#f4b8e4", cyan: "#99d1db", blue: "#8caaee", green: "#a6d189", yellow: "#e5c890", orange: "#ef9f76", red: "#e78284" } },
  // https://github.com/dracula/visual-studio-code/blob/master/src/dracula.yml
  dracula: { name: "dracula", colors: { bg: "#282a36", "bg-deep": "#21222c", base: "#21222c", chip: "#44475a", text: "#f8f8f2", muted: "#c4c4c3", faint: "#6272a4", violet: "#bd93f9", pink: "#ff79c6", cyan: "#8be9fd", blue: "#8be9fd", green: "#50fa7b", yellow: "#f1fa8c", orange: "#ffb86c", red: "#ff5555" } },
  // https://github.com/nordtheme/nord/blob/develop/src/nord.css (faint from github.com/nordtheme/visual-studio-code)
  nord: { name: "nord", colors: { bg: "#2e3440", "bg-deep": "#2e3440", base: "#2e3440", chip: "#3b4252", text: "#eceff4", muted: "#d8dee9", faint: "#616e88", violet: "#b48ead", pink: "#b48ead", cyan: "#88c0d0", blue: "#81a1c1", green: "#a3be8c", yellow: "#ebcb8b", orange: "#d08770", red: "#bf616a" } },
  // https://github.com/morhetz/gruvbox/blob/master/colors/gruvbox.vim
  "gruvbox-dark": { name: "gruvbox dark", colors: { bg: "#282828", "bg-deep": "#1d2021", base: "#1d2021", chip: "#3c3836", text: "#ebdbb2", muted: "#d5c4a1", faint: "#928374", violet: "#d3869b", pink: "#d3869b", cyan: "#8ec07c", blue: "#83a598", green: "#b8bb26", yellow: "#fabd2f", orange: "#fe8019", red: "#fb4934" } },
  // https://github.com/rose-pine/neovim/blob/main/lua/rose-pine/palette.lua
  "rose-pine": { name: "rosé pine", colors: { bg: "#191724", "bg-deep": "#16141f", base: "#16141f", chip: "#26233a", text: "#e0def4", muted: "#908caa", faint: "#6e6a86", violet: "#c4a7e7", pink: "#ebbcba", cyan: "#9ccfd8", blue: "#31748f", green: "#95b1ac", yellow: "#f6c177", orange: "#f6c177", red: "#eb6f92" } },
  // https://github.com/rose-pine/neovim/blob/main/lua/rose-pine/palette.lua
  "rose-pine-moon": { name: "rosé pine moon", colors: { bg: "#232136", "bg-deep": "#1f1d30", base: "#1f1d30", chip: "#393552", text: "#e0def4", muted: "#908caa", faint: "#6e6a86", violet: "#c4a7e7", pink: "#ea9a97", cyan: "#9ccfd8", blue: "#3e8fb0", green: "#95b1ac", yellow: "#f6c177", orange: "#f6c177", red: "#eb6f92" } },
  // https://github.com/sainnhe/everforest/blob/master/autoload/everforest.vim (dark, medium)
  everforest: { name: "everforest", colors: { bg: "#2d353b", "bg-deep": "#232a2e", base: "#232a2e", chip: "#3d484d", text: "#d3c6aa", muted: "#9da9a0", faint: "#7a8478", violet: "#d699b6", pink: "#d699b6", cyan: "#83c092", blue: "#7fbbb3", green: "#a7c080", yellow: "#dbbc7f", orange: "#e69875", red: "#e67e80" } },
  // https://github.com/rebelot/kanagawa.nvim/blob/master/lua/kanagawa/colors.lua (wave)
  "kanagawa-wave": { name: "kanagawa wave", colors: { bg: "#1f1f28", "bg-deep": "#16161d", base: "#181820", chip: "#2a2a37", text: "#dcd7ba", muted: "#c8c093", faint: "#727169", violet: "#957fb8", pink: "#d27e99", cyan: "#7fb4ca", blue: "#7e9cd8", green: "#98bb6c", yellow: "#e6c384", orange: "#ffa066", red: "#e46876" } },
  // https://github.com/joshdick/onedark.vim/blob/main/autoload/onedark.vim (muted is mono-2 from github.com/atom/atom one-dark-syntax)
  "one-dark": { name: "one dark", colors: { bg: "#282c34", "bg-deep": "#282c34", base: "#282c34", chip: "#3e4452", text: "#abb2bf", muted: "#828997", faint: "#5c6370", violet: "#c678dd", pink: "#c678dd", cyan: "#56b6c2", blue: "#61afef", green: "#98c379", yellow: "#e5c07b", orange: "#d19a66", red: "#e06c75" } },
  // https://github.com/projekt0n/github-nvim-theme/blob/main/lua/github-theme/palette/primitives/dark.lua (primer colors)
  "github-dark": { name: "github dark", colors: { bg: "#0d1117", "bg-deep": "#010409", base: "#010409", chip: "#21262d", text: "#e6edf3", muted: "#b1bac4", faint: "#8b949e", violet: "#bc8cff", pink: "#f778ba", cyan: "#76e3ea", blue: "#58a6ff", green: "#3fb950", yellow: "#d29922", orange: "#f0883e", red: "#ff7b72" } },
  // https://github.com/projekt0n/github-nvim-theme/blob/main/lua/github-theme/palette/primitives/dark_dimmed.lua (primer colors)
  "github-dark-dimmed": { name: "github dark dimmed", colors: { bg: "#22272e", "bg-deep": "#1c2128", base: "#1c2128", chip: "#2d333b", text: "#adbac7", muted: "#909dab", faint: "#768390", violet: "#b083f0", pink: "#e275ad", cyan: "#76e3ea", blue: "#539bf5", green: "#57ab5a", yellow: "#c69026", orange: "#e0823d", red: "#f47067" } },
  // https://github.com/altercation/solarized (text is base1, the brighter content tone)
  "solarized-dark": { name: "solarized dark", colors: { bg: "#002b36", "bg-deep": "#002b36", base: "#002b36", chip: "#073642", text: "#93a1a1", muted: "#839496", faint: "#586e75", violet: "#6c71c4", pink: "#d33682", cyan: "#2aa198", blue: "#268bd2", green: "#859900", yellow: "#b58900", orange: "#cb4b16", red: "#dc322f" } },
  // https://github.com/crusoexia/vim-monokai/blob/master/colors/monokai.vim
  monokai: { name: "monokai", colors: { bg: "#272822", "bg-deep": "#211f1c", base: "#211f1c", chip: "#383a3e", text: "#e8e8e3", muted: "#a1a29c", faint: "#75715e", violet: "#ae81ff", pink: "#f92772", cyan: "#66d9ef", blue: "#66d9ef", green: "#a6e22d", yellow: "#e6db74", orange: "#fd9720", red: "#e73c50" } },
  // https://github.com/ayu-theme/ayu-colors/blob/master/themes/dark.yaml (text is its 74% fg over the editor bg)
  "ayu-dark": { name: "ayu dark", colors: { bg: "#10141c", "bg-deep": "#0d1017", base: "#0d1017", chip: "#1b1f29", text: "#bfbdb6", muted: "#939390", faint: "#5a6673", violet: "#d2a6ff", pink: "#f29668", cyan: "#95e6cb", blue: "#59c2ff", green: "#aad94c", yellow: "#ffb454", orange: "#ff8f40", red: "#f07178" } },
  // https://github.com/ayu-theme/ayu-colors/blob/master/themes/mirage.yaml (text is its 77% fg over the editor bg)
  "ayu-mirage": { name: "ayu mirage", colors: { bg: "#242936", "bg-deep": "#181c26", base: "#1f2430", chip: "#171b24", text: "#cccac2", muted: "#a2a29f", faint: "#6e7c8f", violet: "#dfbfff", pink: "#f29e74", cyan: "#95e6cb", blue: "#73d0ff", green: "#d5ff80", yellow: "#ffcd66", orange: "#ffa659", red: "#f28779" } },
  // https://github.com/sdras/night-owl-vscode-theme/blob/main/themes/Night%20Owl-color-theme.json
  "night-owl": { name: "night owl", colors: { bg: "#011627", "bg-deep": "#010e1a", base: "#010e1a", chip: "#0b2942", text: "#d6deeb", muted: "#b2ccd6", faint: "#5f7e97", violet: "#c792ea", pink: "#ff5874", cyan: "#7fdbca", blue: "#82aaff", green: "#c5e478", yellow: "#ffeb95", orange: "#f78c6c", red: "#ef5350" } },
  // https://github.com/whizkydee/vscode-palenight-theme/blob/master/themes/palenight.json
  palenight: { name: "palenight", colors: { bg: "#292d3e", "bg-deep": "#202431", base: "#202431", chip: "#31364a", text: "#bfc7d5", muted: "#a1a8b7", faint: "#697098", violet: "#c792ea", pink: "#ff5874", cyan: "#89ddff", blue: "#82aaff", green: "#c3e88d", yellow: "#ffcb6b", orange: "#f78c6c", red: "#ff5572" } },
  // https://github.com/robb0wen/synthwave-vscode/blob/master/themes/synthwave-color-theme.json
  "synthwave-84": { name: "synthwave '84", colors: { bg: "#262335", "bg-deep": "#171520", base: "#241b2f", chip: "#2a2139", text: "#ffffff", muted: "#b6b1b1", faint: "#848bbd", violet: "#b893ce", pink: "#ff7edb", cyan: "#36f9f6", blue: "#2ee2fa", green: "#72f1b8", yellow: "#fede5d", orange: "#f97e72", red: "#fe4450" } },
  // https://github.com/nyoom-engineering/oxocarbon.nvim/blob/main/lua/oxocarbon/init.lua (grays are its hsluv blends; it has no yellow or orange, so those two come from its light variant)
  oxocarbon: { name: "oxocarbon", colors: { bg: "#161616", "bg-deep": "#131313", base: "#131313", chip: "#262626", text: "#f2f2f2", muted: "#d0d0d0", faint: "#525252", violet: "#be95ff", pink: "#ff7eb6", cyan: "#3ddbd9", blue: "#78a9ff", green: "#42be65", yellow: "#ffab91", orange: "#ff6f00", red: "#ee5396" } },
  // https://github.com/drcmda/poimandres-theme/blob/main/themes/poimandres-color-theme.json (no violet, its teal stands in)
  poimandres: { name: "poimandres", colors: { bg: "#1b1e28", "bg-deep": "#1b1e28", base: "#1b1e28", chip: "#303340", text: "#e4f0fb", muted: "#a6accd", faint: "#767c9d", violet: "#5de4c7", pink: "#f087bd", cyan: "#89ddff", blue: "#add7ff", green: "#5fb3a1", yellow: "#fffac2", orange: "#fffac2", red: "#d0679d" } },
  // https://github.com/raunofreiberg/vesper/blob/main/themes/Vesper-dark-color-theme.json (few hues, its peach stands in for violet)
  vesper: { name: "vesper", colors: { bg: "#101010", "bg-deep": "#101010", base: "#101010", chip: "#232323", text: "#ffffff", muted: "#a0a0a0", faint: "#7e7e7e", violet: "#ffc799", pink: "#ffcfa8", cyan: "#99ffe4", blue: "#99ffe4", green: "#99ffe4", yellow: "#ffc799", orange: "#ff7300", red: "#ff8080" } },
};
