// Local SVG paths only. No external fonts, icons or runtime code.
const Icons = (() => {
  const paths = {
    mark: 'M2 5h12M8 2v3M12 5c-1 5-4 9-10 12m3-9c1 3 3 5 6 7m1 6 5-12 5 12m-8-4h6',
    swap: 'M3 7h17l-4-4M21 17H4l4 4',
    arrow: 'M4 12h16m-6-6 6 6-6 6',
    back: 'M20 12H4m6 6-6-6 6-6',
    down: 'm6 9 6 6 6-6',
    history: 'M3 5v5h5M3 10a9 9 0 1 1 2 8M12 7v5l3 2',
    close: 'm6 6 12 12M18 6 6 18',
    settings: 'M4 6h9m4 0h3M4 12h3m4 0h9M4 18h9m4 0h3M17 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M11 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
    audio: 'M11 4 5 9H2v6h3l6 5V4Zm4 5a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12',
    copy: 'M8 10q0-2 2-2h9q2 0 2 2v9q0 2-2 2h-9q-2 0-2-2zM4 16q-2 0-2-2V5q0-2 2-2h10q2 0 2 2',
    pin: 'M9 4h10l-1 5 3 4v1H6v-1l3-4zM13.5 14v7',
    pinned: 'M5 12l4 4L19 6',
    check: 'm4 12 5 5L20 6',
    search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16l5 5',
    page: 'M5 3h10l4 4v14H5V3Zm9 0v5h5M9 12h6m-6 4h5',
    capture: 'M3 8V5q0-2 2-2h3m8 0h3q2 0 2 2v3M3 16v3q0 2 2 2h3m8 0h3q2 0 2-2v-3M2 12h20',
    globe: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M3 12h18m-9-9c-6 4-6 14 0 18 6-4 6-14 0-18',
    engine: 'm12 3 10 5-10 5L2 8l10-5Zm-10 9 10 5 10-5M2 16l10 5 10-5',
    laptop: 'M4 4h16v13H4zM2 20h20',
    key: 'M21 8a6 6 0 0 1-8 5.7L10 17H7v3H3v-4l6.5-6.5A6 6 0 1 1 21 8Zm-5-1h1v1h-1z',
    panel: 'M3 5h18v14H3zM3 9h18m-6 5h3',
    shield: 'm12 2 8 3v6q0 7-8 11-8-4-8-11V5zM8 12l3 3 5-6',
    link: 'M13 4h7v7M20 4 10 14M9 5H4v15h15v-5',
    save: 'M4 12l5 5L20 6',
    plug: 'M9 3v5m6-5v5m-9 2h12v1c0 4-2 6-6 6s-6-2-6-6v-1Zm6 7v4',
    refresh: 'M20 4v6h-6M4 20v-6h6M4 9a8 8 0 0 1 15-1l1 2M20 15a8 8 0 0 1-15 1l-1-2',
    edit: 'M4 16 16 4a3 3 0 0 1 4 4L8 20l-5 1 1-5Zm10-10 4 4',
    trash: 'M3 6h18m-5 0V3H8v3m-3 0 1 15h12l1-15m-9 4v7m4-7v7'
  };
  function svg(name, size = 18) {
    return '<svg aria-hidden="true" width="' + size + '" height="' + size +
      '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' +
      paths[name] + '"/></svg>';
  }
  return { svg };
})();
