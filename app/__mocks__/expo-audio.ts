// expo-audio exige módulo nativo e nem sequer importa no Jest: o pacote toca em
// `prototype` de uma classe nativa já no topo do arquivo. Por isso o mock vive
// aqui, ao lado de node_modules, e é aplicado automaticamente a todo teste.
//
// O que ele simula é a forma da API, não o comportamento: gravação e reprodução
// de som só se validam no aparelho. O que os testes cobrem é a tela abrir, o
// fluxo navegar e a evidência de áudio entrar no banco e na fila.
export const RecordingPresets = {
  HIGH_QUALITY: { extension: '.m4a' },
  LOW_QUALITY: { extension: '.m4a' },
};

export const AudioModule = {
  requestRecordingPermissionsAsync: async () => ({ granted: true, status: 'granted' }),
  getRecordingPermissionsAsync: async () => ({ granted: true, status: 'granted' }),
};

export async function setAudioModeAsync() {}

export function useAudioRecorder() {
  return {
    uri: 'file:///cache/gravacao.m4a',
    prepareToRecordAsync: async () => {},
    record: () => {},
    stop: async () => {},
  };
}

export function useAudioRecorderState() {
  return { canRecord: true, isRecording: false, durationMillis: 0, mediaServicesDidReset: false, url: null };
}

export function useAudioPlayer() {
  return { play: () => {}, pause: () => {}, seekTo: async () => {}, remove: () => {} };
}

export function useAudioPlayerStatus() {
  return {
    id: 'tocador-de-teste',
    currentTime: 0,
    duration: 0,
    playing: false,
    loop: false,
    mute: false,
    didJustFinish: false,
    playbackState: 'idle',
    timeControlStatus: 'paused',
    reasonForWaitingToPlay: '',
  };
}
