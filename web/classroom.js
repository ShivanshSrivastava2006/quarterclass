export const VOICES = [
  { id: 'teacher', name: 'Teacher', role: 'patient class teacher', voice: 'Aoede' },
  { id: 'mira', name: 'Mira', role: 'curious classmate who asks concise questions', voice: 'Leda' },
  { id: 'leo', name: 'Leo', role: 'analytical classmate who checks reasoning', voice: 'Charon' },
];

export function parseRoomCommand(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  if (/^\/discuss$/i.test(text)) return { type: 'discuss' };
  const call = text.match(/^\/call\s+([\w-]+)$/i);
  if (call) return { type: 'call', name: call[1] };
  const addressed = text.match(/^\/to\s+([\w-]+)\s*:\s*([\s\S]+)$/i);
  if (addressed) return { type: 'ask', name: addressed[1], text: addressed[2].trim() };
  return { type: 'ask', name: 'Teacher', text };
}

export class Classroom {
  constructor({ roomFactory, onEvent = () => {}, timeoutMs = 8000 } = {}) {
    this.roomFactory = roomFactory;
    this.onEvent = onEvent;
    this.timeoutMs = timeoutMs;
    this.key = '';
    this.live = false;
    this.rooms = new Map();
    this.floor = 'teacher';
    this.lastQuestion = '';
    this.closed = false;
  }

  async join({ live = false, apiKey = '' } = {}) {
    this.live = live;
    this.key = apiKey;
    this.closed = false;
    await this.ensureVoice('teacher');
    this.onEvent({ type: 'floor', voice: VOICES[0] });
  }

  voice(nameOrId) {
    const key = String(nameOrId || '').toLowerCase();
    return VOICES.find((voice) => voice.id.toLowerCase() === key || voice.name.toLowerCase() === key);
  }

  async ensureVoice(id) {
    if (this.closed) throw new Error('This class has ended. Join again to continue.');
    const voice = this.voice(id);
    if (!voice) throw new Error(`No class voice named “${id}”. Try Teacher, Mira, or Leo.`);
    if (this.rooms.has(voice.id)) return this.rooms.get(voice.id);
    let room;
    room = this.roomFactory(voice, { live: this.live, apiKey: this.key, onEvent: (event) => {
      if (event.type === 'learner' && typeof event.text === 'string' && event.text.trim()) this.lastQuestion = event.text.trim().slice(0, 1000);
      if (event.type === 'audio') event.voiceId = voice.id;
      if (event.type === 'teacher') event.voice = voice;
      if (event.type === 'turn-complete') room?.onTurnComplete?.();
      if (event.type === 'turn-complete' || event.type === 'interrupted') this.onEvent({ ...event, voiceId: voice.id });
      else this.onEvent({ ...event, voiceId: voice.id });
    } });
    this.rooms.set(voice.id, room);
    try { await room.connect(this.key, voice); }
    catch (error) { this.rooms.delete(voice.id); room.close(); throw error; }
    if (this.closed) {
      this.rooms.delete(voice.id);
      room.close();
      throw new Error('This class has ended. Join again to continue.');
    }
    this.onEvent({ type: 'voice-ready', voice });
    return room;
  }

  async call(nameOrId) {
    const voice = this.voice(nameOrId);
    if (!voice) throw new Error(`No class voice named “${nameOrId}”. Try Teacher, Mira, or Leo.`);
    const previousFloor = this.floor;
    this.floor = null;
    try {
      await this.ensureVoice(voice.id);
      if (this.closed) throw new Error('This class has ended. Join again to continue.');
      this.floor = voice.id;
    } catch (error) {
      if (!this.closed) {
        this.floor = previousFloor;
        const previousVoice = this.voice(previousFloor);
        if (previousVoice) this.onEvent({ type: 'floor', voice: previousVoice });
      }
      throw error;
    }
    this.onEvent({ type: 'floor', voice });
    return voice;
  }

  sendAudio(base64Pcm) {
    this.rooms.get(this.floor)?.sendAudio(base64Pcm);
  }

  async ask(nameOrId, text) {
    const clean = String(text || '').trim().slice(0, 1000);
    if (!clean) return;
    const voice = await this.call(nameOrId);
    this.lastQuestion = clean;
    this.onEvent({ type: 'question', text: clean, voice });
    this.rooms.get(voice.id)?.sendText(clean);
  }

  async discuss() {
    if (!this.lastQuestion) throw new Error('Ask a question first, then start a discuss round.');
    this.onEvent({ type: 'discussion-start' });
    for (const voice of VOICES) {
      if (this.closed) return;
      try {
        await this.call(voice.id);
        const room = this.rooms.get(voice.id);
        const completed = new Promise((resolve) => {
          let done = false;
          let timer;
          const finish = (result) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            if (room.onTurnComplete === handleTurnComplete) room.onTurnComplete = prior;
            resolve(result);
          };
          const prior = room.onTurnComplete;
          const handleTurnComplete = () => { prior?.(); finish(true); };
          room.onTurnComplete = handleTurnComplete;
          timer = setTimeout(() => finish(false), this.timeoutMs);
        });
        room.sendText(`Join this short class discussion. Respond in one or two spoken sentences to: ${this.lastQuestion}`);
        const spoke = await completed;
        if (!spoke) this.onEvent({ type: 'voice-silent', voice });
      } catch (error) {
        this.onEvent({ type: 'voice-silent', voice, reason: error.message });
      }
    }
    if (!this.closed) {
      await this.call('teacher');
      this.onEvent({ type: 'discussion-complete' });
    }
  }

  leave() {
    this.closed = true;
    for (const room of this.rooms.values()) room.close();
    this.rooms.clear();
    this.key = '';
    this.onEvent({ type: 'left' });
  }
}
