'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import styles from './VoiceRecorder.module.css';

type RecordingStatus = 'idle' | 'recording' | 'stopped' | 'transcribing' | 'success' | 'error';

const VoiceRecorder = () => {
  // Estados del diseño visual
  const [seconds, setSeconds] = useState(0);

  // Estados de funcionalidad
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioURL, setAudioURL] = useState<string>('');
  const [transcription, setTranscription] = useState('');
  const [status, setStatus] = useState<RecordingStatus>('idle');
  const [error, setError] = useState('');
  const [audioLevel, setAudioLevel] = useState(0);
  const [isTranscribing, setIsTranscribing] = useState(false);

  // Refs
  const sphereRef = useRef<HTMLDivElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const microphoneRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const transcriptionTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Determinar si está grabando basado en el estado
  const isActive = status === 'recording';

  // Formatear el tiempo (MM:SS)
  const formatTime = (totalSeconds: number): string => {
    const mins = Math.floor(totalSeconds / 60).toString().padStart(2, '0');
    const secs = (totalSeconds % 60).toString().padStart(2, '0');
    return `${mins}:${secs}`;
  };

  // Función para transcribir audio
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

  // Iniciar temporizador
  const startTimer = useCallback(() => {
    if (timerIntervalRef.current) {
      clearInterval(timerIntervalRef.current);
    }
    setSeconds(0);

    timerIntervalRef.current = setInterval(() => {
      setSeconds(prev => prev + 1);
    }, 1000);
  }, []);

  // Detener temporizador
  const stopTimer = useCallback(() => {
    if (timerIntervalRef.current) {
      clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
  }, []);

  // Actualizar nivel de audio
  const updateAudioLevel = useCallback(() => {
    if (analyserRef.current && status === 'recording') {
      const dataArray = new Uint8Array(analyserRef.current.frequencyBinCount);
      analyserRef.current.getByteFrequencyData(dataArray);
      const average = dataArray.reduce((a, b) => a + b) / dataArray.length;
      setAudioLevel(Math.min(average / 128, 1));
      requestAnimationFrame(updateAudioLevel);
    }
  }, [status]);

  // Iniciar grabación con toda la funcionalidad
  const startRecording = useCallback(async () => {
    try {
      setError('');
      setTranscription('');
      setStatus('recording');
      startTimer();

      // Vibrar si está en móvil
      if ('vibrate' in navigator) {
        navigator.vibrate(50);
      }

      // Configurar grabación de audio
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          sampleRate: 16000,
          channelCount: 1,
        }
      });

      // Configurar análisis de audio para medidor de nivel
      audioContextRef.current = new AudioContext();
      analyserRef.current = audioContextRef.current.createAnalyser();
      microphoneRef.current = audioContextRef.current.createMediaStreamSource(stream);
      microphoneRef.current.connect(analyserRef.current);
      analyserRef.current.fftSize = 256;

      // Iniciar actualización de nivel de audio
      updateAudioLevel();

      // Crear MediaRecorder
      const mediaRecorder = new MediaRecorder(stream, {
        mimeType: 'audio/webm;codecs=opus',
        audioBitsPerSecond: 128000
      });

      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      mediaRecorder.onstop = async () => {
        stopTimer();
        const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        setAudioBlob(audioBlob);
        const url = URL.createObjectURL(audioBlob);
        setAudioURL(url);

        // Limpiar recursos de audio
        stream.getTracks().forEach(track => track.stop());
        if (audioContextRef.current) {
          audioContextRef.current.close();
          audioContextRef.current = null;
        }
        analyserRef.current = null;
        microphoneRef.current = null;

        // Transcribir automáticamente
        if (audioBlob.size > 0) {
          setTimeout(() => transcribeAudio(audioBlob), 500);
        }
      };

      // Iniciar grabación
      mediaRecorder.start(100);

    } catch (err) {
      setError('No se pudo acceder al micrófono. Asegúrate de dar permisos.');
      setStatus('error');
      stopTimer();
      console.error('Error al acceder al micrófono:', err);
    }
  }, [startTimer, stopTimer, updateAudioLevel, transcribeAudio]);

  // Detener grabación
  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && status === 'recording') {
      mediaRecorderRef.current.stop();
      setStatus('stopped');
      setAudioLevel(0);
    }
  }, [status]);

  // Alternar grabación
  const toggleRecording = useCallback(() => {
    if (status === 'recording') {
      stopRecording();
    } else {
      startRecording();
    }
  }, [status, startRecording, stopRecording]);

  // Detener grabación por inactividad
  useEffect(() => {
    if (status === 'recording' && audioLevel < 0.05 && seconds > 5) {
      if (!transcriptionTimeoutRef.current) {
        transcriptionTimeoutRef.current = setTimeout(() => {
          if (status === 'recording' && seconds > 5) {
            stopRecording();
          }
        }, 3000);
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
  }, [status, audioLevel, seconds, stopRecording]);

  // Detener automáticamente después de 5 minutos (300 segundos)
  useEffect(() => {
    if (status === 'recording' && seconds >= 300) {
      stopRecording();
    }
  }, [status, seconds, stopRecording]);

  // Efecto del movimiento del ratón (solo cuando no está grabando)
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isActive && sphereRef.current) {
        const sphere = sphereRef.current;
        const rect = sphere.getBoundingClientRect();
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;

        const moveX = (e.clientX - centerX) / 15;
        const moveY = (e.clientY - centerY) / 15;

        sphere.style.transform = `translate(${moveX}px, ${moveY}px)`;
      }
    };

    const handleMouseLeave = () => {
      if (sphereRef.current) {
        sphereRef.current.style.transform = `translate(0px, 0px)`;
      }
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseleave', handleMouseLeave);

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseleave', handleMouseLeave);
    };
  }, [isActive]);

  // Limpieza de recursos
  useEffect(() => {
    return () => {
      stopTimer();

      if (transcriptionTimeoutRef.current) {
        clearTimeout(transcriptionTimeoutRef.current);
      }

      if (audioURL) {
        URL.revokeObjectURL(audioURL);
      }

      // Limpiar recursos de audio
      if (audioContextRef.current) {
        audioContextRef.current.close();
      }
    };
  }, [audioURL, stopTimer]);

  // Funciones auxiliares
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
    if (status === 'recording') {
      stopRecording();
    }

    setIsTranscribing(false);
    setStatus('idle');
    setAudioBlob(null);
    if (audioURL) {
      URL.revokeObjectURL(audioURL);
      setAudioURL('');
    }
    setTranscription('');
    setError('');
    setSeconds(0);
    setAudioLevel(0);
    stopTimer();
    audioChunksRef.current = [];
    mediaRecorderRef.current = null;

    if (transcriptionTimeoutRef.current) {
      clearTimeout(transcriptionTimeoutRef.current);
      transcriptionTimeoutRef.current = null;
    }
  };

  return (
    <div className={styles.voiceRecorderContainer}>
      {/* Componente visual principal */}
      <div className={`${styles.voiceContainer} ${isActive ? styles.isActive : ''}`}>
        {/* Glow de fondo */}
        <div className={styles.bgGlow}></div>

        {/* Ondas (Solo visibles al activar) */}
        {isActive && (
          <>
            <div className={styles.wave}></div>
            <div className={styles.wave}></div>
            <div className={styles.wave}></div>
          </>
        )}

        {/* Esfera Central */}
        <div
          ref={sphereRef}
          className={styles.sphere}
          onClick={toggleRecording}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              toggleRecording();
            }
          }}
          aria-label={isActive ? "Detener grabación" : "Iniciar grabación"}
        >
          <div className={styles.particles}></div>
          <svg
            className={styles.micIcon}
            xmlns="http://www.w3.org/2000/svg"
            width="32"
            height="32"
            fill="currentColor"
            viewBox="0 0 16 16"
            aria-hidden="true"
          >
            {isActive ? (
                <>
              <path d="M3.5 6.5A.5.5 0 0 1 4 7v1a4 4 0 0 0 8 0V7a.5.5 0 0 1 1 0v1a5 5 0 0 1-4.5 4.975V15h3a.5.5 0 0 1 0 1h-7a.5.5 0 0 1 0-1h3v-2.025A5 5 0 0 1 3 8V7a.5.5 0 0 1 .5-.5z"/>
                <path d="M5 3a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0V3z"/>
                </>
            ) : (
              <>
                <path d="M3.5 6.5A.5.5 0 0 1 4 7v1a4 4 0 0 0 8 0V7a.5.5 0 0 1 1 0v1a5 5 0 0 1-4.5 4.975V15h3a.5.5 0 0 1 0 1h-7a.5.5 0 0 1 0-1h3v-2.025A5 5 0 0 1 3 8V7a.5.5 0 0 1 .5-.5z"/>
                <path d="M5 3a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0V3z"/>
              </>
            )}
          </svg>

          {/* Indicador de nivel de audio durante grabación */}
          {isActive && (
            <div className={styles.audioLevelIndicator}>
              <div
                className={styles.audioLevelBar}
                style={{ width: `${audioLevel * 100}%` }}
              />
            </div>
          )}
        </div>

        {/* Texto de Estado */}
        <div className={styles.statusText}>
          {isActive ? 'Grabando...' :
           isTranscribing ? 'Transcribiendo...' :
           transcription ? 'Transcripción lista' :
           'Presiona para Escuchar'}
        </div>

        {/* Timer visual - siempre visible si hay segundos o está grabando */}
        <div className={`${styles.timer} ${(isActive || seconds > 0) ? styles.timerVisible : ''}`}>
          {formatTime(seconds)}
        </div>
      </div>

      {/* Controles adicionales */}
      <div className={styles.controlsContainer}>
        <div className="space-x-2">
          {transcription && (
            <>
              <button
                type="button"
                onClick={handleCopy}
                className="text-white"
              >
                Copiar texto
              </button>
              <button
                type="button"
                onClick={handleDownload}
                        className="text-white"
              >
                Descargar
              </button>
            </>
          )}
          {(transcription || error) && (
            <button
              type="button"
              onClick={handleClear}
            className="text-white"
            >
              Limpiar todo
            </button>
          )}
        </div>
      </div>

      {/* Panel de resultados */}
      <div className="text-white">
        {/* Mensaje de error */}
        {error && (
          <div className={styles.errorMessage}>
            <p>{error}</p>
          </div>
        )}

        {/* Resultado de transcripción */}
        {transcription && (
          <div className={styles.transcriptionContainer}>
            <div className={styles.transcriptionContent}>
              <pre className={styles.transcriptionText}>
                {transcription}
              </pre>
            </div>
          </div>
        )}

        {/* Mensaje cuando no hay transcripción pero el audio fue procesado */}
        {status === 'success' && !transcription && (
          <div className={styles.noTextMessage}>
            <p>
              Audio procesado, pero no se detectó texto. Intenta hablar más claro.
            </p>
            <button
              type="button"
              onClick={startRecording}
              className={styles.retryButton}
            >
              Grabar de nuevo
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default VoiceRecorder;
