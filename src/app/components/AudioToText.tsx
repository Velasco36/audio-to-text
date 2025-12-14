'use client';

import { useState, useCallback, useRef, useEffect } from 'react';
import { Mic, Square, Loader2, Download, Copy, Trash2, Volume2, Languages } from 'lucide-react';

type RecordingStatus = 'idle' | 'recording' | 'stopped' | 'transcribing' | 'success' | 'error';

export default function AudioToText() {
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioURL, setAudioURL] = useState<string>('');
  const [transcription, setTranscription] = useState('');
  const [status, setStatus] = useState<RecordingStatus>('idle');
  const [error, setError] = useState('');
  const [recordingTime, setRecordingTime] = useState(0);
  const [isRecording, setIsRecording] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [isTranscribing, setIsTranscribing] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const microphoneRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const transcriptionTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Función para transcribir audio automáticamente
  const transcribeAudio = useCallback(async (blob: Blob) => {
    if (blob.size === 0) {
      setError('El audio está vacío');
      setStatus('error');
      return;
    }

    setIsTranscribing(true);
    setStatus('transcribing');
    setError('');

    try {
      // Crear FormData con el blob de audio
      const formData = new FormData();
      formData.append('file', blob, 'grabacion.webm');
      formData.append('filename', 'grabacion.webm');

      const response = await fetch('/api/audio-to-text', {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) {
        throw new Error(`Error ${response.status}: ${response.statusText}`);
      }

      const data = await response.json();
      setTranscription(data.text || data.transcription || '');
      setStatus('success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al transcribir el audio');
      setStatus('error');
    } finally {
      setIsTranscribing(false);
    }
  }, []);

  // Inicializar grabación
  const startRecording = useCallback(async () => {
    try {
      setError('');
      setTranscription(''); // Limpiar transcripción anterior

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          sampleRate: 16000, // Frecuencia óptima para transcripción
          channelCount: 1, // Mono es mejor para transcripción
        }
      });

      // Configurar análisis de audio para el medidor de nivel
      audioContextRef.current = new AudioContext();
      analyserRef.current = audioContextRef.current.createAnalyser();
      microphoneRef.current = audioContextRef.current.createMediaStreamSource(stream);
      microphoneRef.current.connect(analyserRef.current);
      analyserRef.current.fftSize = 256;

      // Crear MediaRecorder
      const mediaRecorder = new MediaRecorder(stream, {
        mimeType: 'audio/webm;codecs=opus',
        audioBitsPerSecond: 128000 // Bitrate óptimo para voz
      });

      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      mediaRecorder.onstop = async () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        setAudioBlob(audioBlob);
        const url = URL.createObjectURL(audioBlob);
        setAudioURL(url);

        // Limpiar recursos de audio
        stream.getTracks().forEach(track => track.stop());
        if (audioContextRef.current) {
          audioContextRef.current.close();
        }

        // Transcribir automáticamente después de un breve delay
        if (audioBlob.size > 0) {
          setTimeout(() => transcribeAudio(audioBlob), 500);
        }
      };

      // Iniciar grabación
      mediaRecorder.start(100); // Capturar chunks cada 100ms
      setIsRecording(true);
      setStatus('recording');
      setRecordingTime(0);

      // Actualizar tiempo
      timerRef.current = setInterval(() => {
        setRecordingTime(prev => prev + 1);
      }, 1000);

      // Actualizar nivel de audio
      const updateAudioLevel = () => {
        if (analyserRef.current && isRecording) {
          const dataArray = new Uint8Array(analyserRef.current.frequencyBinCount);
          analyserRef.current.getByteFrequencyData(dataArray);
          const average = dataArray.reduce((a, b) => a + b) / dataArray.length;
          setAudioLevel(Math.min(average / 128, 1)); // Normalizar entre 0 y 1
          requestAnimationFrame(updateAudioLevel);
        }
      };
      updateAudioLevel();

    } catch (err) {
      setError('No se pudo acceder al micrófono. Asegúrate de dar permisos.');
      setStatus('error');
      console.error('Error al acceder al micrófono:', err);
    }
  }, [transcribeAudio]);

  // Detener grabación automáticamente después de X segundos (opcional)
  useEffect(() => {
    if (isRecording && recordingTime >= 300) { // 5 minutos máximo
      stopRecording();
    }
  }, [isRecording, recordingTime]);

  // Detener grabación
  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      setStatus('stopped');

      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    }
  }, [isRecording]);

  // Detener grabación por inactividad (si no hay sonido por X segundos)
  useEffect(() => {
    if (isRecording && audioLevel < 0.05) { // Umbral bajo de sonido
      if (!transcriptionTimeoutRef.current) {
        transcriptionTimeoutRef.current = setTimeout(() => {
          if (isRecording && recordingTime > 5) { // Solo si lleva más de 5 segundos
            stopRecording();
          }
        }, 3000); // 3 segundos de silencio
      }
    } else {
      if (transcriptionTimeoutRef.current) {
        clearTimeout(transcriptionTimeoutRef.current);
        transcriptionTimeoutRef.current = null;
      }
    }

    return () => {
      if (transcriptionTimeoutRef.current) {
        clearTimeout(transcriptionTimeoutRef.current);
      }
    };
  }, [isRecording, audioLevel, recordingTime, stopRecording]);

  // Formatear tiempo (MM:SS)
  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(transcription);
  };

  const handleDownload = () => {
    if (!transcription) return;

    const blob = new Blob([transcription], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `transcripcion-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleClear = () => {
    // Detener grabación si está en curso
    if (isRecording) {
      stopRecording();
    }

    // Cancelar transcripción en progreso
    setIsTranscribing(false);
    setStatus('idle');

    // Limpiar estados
    setAudioBlob(null);
    if (audioURL) {
      URL.revokeObjectURL(audioURL);
      setAudioURL('');
    }
    setTranscription('');
    setError('');
    setRecordingTime(0);
    setAudioLevel(0);

    // Limpiar referencias
    audioChunksRef.current = [];
    mediaRecorderRef.current = null;

    // Limpiar timeouts
    if (transcriptionTimeoutRef.current) {
      clearTimeout(transcriptionTimeoutRef.current);
      transcriptionTimeoutRef.current = null;
    }
  };

  // Limpiar al desmontar
  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (transcriptionTimeoutRef.current) clearTimeout(transcriptionTimeoutRef.current);
      if (audioURL) URL.revokeObjectURL(audioURL);
    };
  }, [audioURL]);

  return (
    <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-xl p-6 md:p-8">
      <div className="space-y-6">
        {/* Grabación de Audio */}
        <div className="border-2 border-dashed border-gray-300 dark:border-gray-700 rounded-xl p-8 text-center transition-colors hover:border-blue-500 dark:hover:border-blue-400">
          <div className="flex flex-col items-center justify-center space-y-6">
            {/* Estado actual */}
            <div className="flex items-center justify-center space-x-3 mb-2">
              <div className={`p-3 rounded-full ${
                isRecording ? 'bg-red-100 dark:bg-red-900' :
                isTranscribing ? 'bg-blue-100 dark:bg-blue-900' :
                transcription ? 'bg-green-100 dark:bg-green-900' :
                'bg-blue-100 dark:bg-blue-900'
              }`}>
                {isRecording ? (
                  <Volume2 className="w-6 h-6 text-red-600 dark:text-red-300" />
                ) : isTranscribing ? (
                  <Loader2 className="w-6 h-6 text-blue-600 dark:text-blue-300 animate-spin" />
                ) : transcription ? (
                  <Languages className="w-6 h-6 text-green-600 dark:text-green-300" />
                ) : (
                  <Mic className="w-6 h-6 text-blue-600 dark:text-blue-300" />
                )}
              </div>
              <div className="text-left">
                <p className="font-semibold text-gray-800 dark:text-white">
                  {isRecording ? 'Grabando...' :
                   isTranscribing ? 'Transcribiendo...' :
                   transcription ? 'Transcripción completa' :
                   'Listo para grabar'}
                </p>
                <p className="text-sm text-gray-600 dark:text-gray-400">
                  {isRecording ? 'Habla ahora - se transcribirá automáticamente' :
                   isTranscribing ? 'Procesando tu voz...' :
                   transcription ? 'Texto listo para copiar' :
                   'Haz clic para comenzar'}
                </p>
              </div>
            </div>

            {/* Controles de Grabación */}
            <div className="space-y-4">
              <div className="flex flex-col items-center space-y-4">
                {isRecording ? (
                  <>
                    {/* Medidor de nivel de audio */}
                    <div className="w-full max-w-md space-y-2">
                      <div className="flex justify-between text-xs text-gray-600 dark:text-gray-400">
                        <span>Bajo</span>
                        <span>Nivel de voz</span>
                        <span>Alto</span>
                      </div>
                      <div className="w-full h-4 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-green-500 via-yellow-500 to-red-500 transition-all duration-100"
                          style={{ width: `${audioLevel * 100}%` }}
                        />
                      </div>
                    </div>

                    {/* Tiempo de grabación */}
                    <div className="text-3xl font-mono font-bold text-gray-800 dark:text-white">
                      {formatTime(recordingTime)}
                    </div>

                    {/* Botón para detener */}
                    <button
                      type="button"
                      onClick={stopRecording}
                      className="flex items-center space-x-3 px-8 py-4 bg-red-600 hover:bg-red-700 text-white font-semibold rounded-full shadow-lg transition-all duration-300 transform hover:scale-105"
                    >
                      <Square className="w-6 h-6" />
                      <span className="text-lg">Detener y Transcribir</span>
                    </button>

                    <p className="text-sm text-gray-600 dark:text-gray-400 italic">
                      Se transcribirá automáticamente al detener
                    </p>
                  </>
                ) : (
                  <>
                    {/* Botón para empezar */}
                    <button
                      type="button"
                      onClick={startRecording}
                      disabled={isTranscribing}
                      className="flex items-center space-x-3 px-8 py-4 bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 text-white font-semibold rounded-full shadow-lg transition-all duration-300 transform hover:scale-105 disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none"
                    >
                      <Mic className="w-6 h-6" />
                      <span className="text-lg">
                        {audioBlob ? 'Grabar Nueva Voz' : 'Comenzar Grabación'}
                      </span>
                    </button>

                    <p className="text-sm text-gray-600 dark:text-gray-400">
                      Máximo 5 minutos por grabación
                    </p>
                  </>
                )}
              </div>
            </div>

            {/* Audio Grabado y Estado de Transcripción */}
            {(audioURL || isTranscribing) && !isRecording && (
              <div className="mt-6 p-4 bg-gray-50 dark:bg-gray-900 rounded-lg w-full">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-3">
                    <div className={`p-2 rounded-full ${isTranscribing ? 'animate-pulse' : ''}`}>
                      {isTranscribing ? (
                        <Loader2 className="w-5 h-5 text-blue-600 dark:text-blue-400 animate-spin" />
                      ) : (
                        <Volume2 className="w-5 h-5 text-gray-600 dark:text-gray-400" />
                      )}
                    </div>
                    <div className="text-left">
                      <p className="font-medium text-gray-800 dark:text-gray-200">
                        {isTranscribing ? 'Procesando audio...' : 'Audio Grabado'}
                      </p>
                      <p className="text-sm text-gray-500 dark:text-gray-400">
                        {isTranscribing ? 'Convirtiendo voz a texto...' :
                         `Duración: ${formatTime(recordingTime)} • ${Math.round((audioBlob?.size || 0) / 1024)} KB`}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center space-x-2">
                    {!isTranscribing && audioURL && (
                      <audio controls className="h-8">
                        <source src={audioURL} type="audio/webm" />
                        Tu navegador no soporta el elemento de audio.
                      </audio>
                    )}
                    <button
                      type="button"
                      onClick={handleClear}
                      className="p-2 text-gray-500 hover:text-red-500 transition-colors"
                      title="Limpiar todo"
                    >
                      <Trash2 className="w-5 h-5" />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Error Message */}
        {error && (
          <div className="p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg animate-fadeIn">
            <p className="text-red-600 dark:text-red-400 text-sm">{error}</p>
          </div>
        )}

        {/* Transcription Result */}
        {transcription && (
          <div className="space-y-4 animate-fadeIn">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-3">
                <div className="p-2 bg-green-100 dark:bg-green-900 rounded-full">
                  <Languages className="w-5 h-5 text-green-600 dark:text-green-300" />
                </div>
                <h3 className="text-lg font-semibold text-gray-800 dark:text-white">
                  Transcripción Automática
                </h3>
              </div>
              <div className="flex space-x-2">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="flex items-center space-x-2 px-4 py-2 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 rounded-lg transition-colors"
                  title="Copiar al portapapeles"
                >
                  <Copy className="w-4 h-4" />
                  <span className="text-sm">Copiar</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="flex items-center space-x-2 px-4 py-2 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 rounded-lg transition-colors"
                  title="Descargar como archivo de texto"
                >
                  <Download className="w-4 h-4" />
                  <span className="text-sm">Descargar</span>
                </button>
              </div>
            </div>

            <div className="bg-gray-50 dark:bg-gray-900 rounded-xl p-6 border border-gray-200 dark:border-gray-700">
              <div className="prose dark:prose-invert max-w-none">
                <pre className="whitespace-pre-wrap text-gray-800 dark:text-gray-200 font-sans leading-relaxed text-base">
                  {transcription}
                </pre>
              </div>
            </div>

            {/* Acciones rápidas */}
            <div className="flex justify-center space-x-4 pt-4">
              <button
                type="button"
                onClick={startRecording}
                className="flex items-center space-x-2 px-4 py-2 text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 transition-colors"
              >
                <Mic className="w-4 h-4" />
                <span>Grabar otra nota</span>
              </button>
            </div>
          </div>
        )}

        {/* Status Messages */}
        {status === 'success' && !transcription && (
          <div className="p-4 bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-lg text-center animate-fadeIn">
            <p className="text-yellow-700 dark:text-yellow-400">
              Audio procesado, pero no se detectó texto. Intenta hablar más claro.
            </p>
            <button
              type="button"
              onClick={startRecording}
              className="mt-2 text-blue-600 dark:text-blue-400 hover:underline"
            >
              Grabar de nuevo
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
