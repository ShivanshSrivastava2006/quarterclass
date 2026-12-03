(() => {
  const $ = (selector) => document.querySelector(selector);
  const join = $('#join'), mute = $('#mute'), leave = $('#leave');
  const status = $('#status'), form = $('#ask-form'), question = $('#question');
  const dot = $('#connection-dot'), hint = $('#speech-hint');
  let socket = null, stream = null, recognition = null, active = false, muted = false;
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const state = (name, message) => { status.dataset.state = name; status.textContent = message; };
  const wsUrl = () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/room`;
  const stopRecognition = () => { try { recognition?.stop(); } catch (_) {} recognition = null; };

  function startRecognition() {
    if (!Recognition || muted || !active) return;
    stopRecognition();
    recognition = new Recognition();
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      const transcript = [...event.results].slice(event.resultIndex).map((result) => result[0].transcript).join(' ').trim();
      if (transcript) ask(transcript);
    };
    recognition.onerror = (event) => {
      if (event.error === 'not-allowed') state('error', 'Speech recognition permission was denied. You can type your question below.');
      else if (event.error !== 'no-speech' && event.error !== 'aborted') state('connected', 'Connected. Type a question or try speaking again.');
    };
    recognition.onend = () => { if (active && !muted) setTimeout(startRecognition, 250); };
    try { recognition.start(); } catch (_) {}
  }

  function connectSocket() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl());
      socket = ws;
      const timer = setTimeout(() => { ws.close(); reject(new Error('The room did not respond. Try joining again.')); }, 5000);
      ws.onopen = () => {};
      ws.onmessage = (event) => {
        let message;
        try { message = JSON.parse(event.data); } catch (_) { return; }
        if (message.type === 'ready') {
          clearTimeout(timer); resolve();
          return;
        }
        if (message.type === 'answer') {
          state('speaking', 'Teacher is responding.');
          window.classBoard.add('teacher', message.text);
          if ('speechSynthesis' in window) {
            window.speechSynthesis.cancel();
            const utterance = new SpeechSynthesisUtterance(message.text);
            utterance.onend = () => { if (active) state('connected', 'Listening. Ask another question when you are ready.'); };
            window.speechSynthesis.speak(utterance);
          } else state('connected', 'Teacher replied. Ask another question when you are ready.');
        } else if (message.type === 'error') state('error', message.message);
      };
      ws.onerror = () => { clearTimeout(timer); reject(new Error('Could not connect to the local room. Check that the server is running.')); };
      ws.onclose = () => {
        clearTimeout(timer);
        if (active) { state('error', 'Room connection ended. Leave and join again to reconnect.'); dot.dataset.on = 'false'; }
      };
    });
  }

  async function joinRoom() {
    join.disabled = true;
    state('connecting', 'Connecting to the local room…');
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microphone access requires localhost or a secure browser connection.');
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      await connectSocket();
      active = true;
      join.hidden = true; mute.disabled = leave.disabled = false; form.hidden = false;
      dot.dataset.on = 'true';
      state('connected', Recognition ? 'Connected. Speak or type a question.' : 'Connected. Type a question below; speech recognition is unavailable in this browser.');
      if (!Recognition) hint.textContent = 'Speech recognition is unavailable here. Your microphone stays local; type your question.';
      else startRecognition();
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop()); stream = null;
      join.disabled = false;
      state('error', error.message || 'Could not join. Check microphone permission and try again.');
    }
  }

  function ask(text) {
    const clean = text.trim().slice(0, 1000);
    if (!clean || !socket || socket.readyState !== WebSocket.OPEN) return;
    window.speechSynthesis?.cancel();
    window.classBoard.add('question', clean);
    socket.send(JSON.stringify({ type: 'ask', text: clean }));
    question.value = '';
    state('connected', 'Question sent.');
  }

  function leaveRoom() {
    active = false;
    stopRecognition();
    window.speechSynthesis?.cancel();
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'leave' }));
    socket?.close(); socket = null;
    stream?.getTracks().forEach((track) => track.stop()); stream = null;
    muted = false;
    join.hidden = false; join.disabled = false; mute.disabled = leave.disabled = true;
    mute.textContent = 'Mute microphone'; form.hidden = true; dot.dataset.on = 'false';
    state('ended', 'You left the class. Join again whenever you like.');
  }

  join.addEventListener('click', joinRoom);
  leave.addEventListener('click', leaveRoom);
  mute.addEventListener('click', () => {
    muted = !muted;
    stream?.getAudioTracks().forEach((track) => { track.enabled = !muted; });
    mute.textContent = muted ? 'Unmute microphone' : 'Mute microphone';
    if (muted) { stopRecognition(); state('connected', 'Microphone muted.'); }
    else { state('connected', 'Listening.'); startRecognition(); }
  });
  form.addEventListener('submit', (event) => { event.preventDefault(); ask(question.value); });
})();
