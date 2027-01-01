// A steady beat that browsers don't slow down when the tab is in the background.
let t = 0; onmessage = (e) => { clearInterval(t); if (e.data) t = setInterval(() => postMessage(0), e.data); };
