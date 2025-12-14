import AudioToText from './components/AudioToText';
import VoiceRecorder from './components/VoiceRecorder/VoiceRecorder';

export default function Home() {
  return (
    <div className="bg-[#0f172a] p-4 md:p-8">
      <div className="max-w-4xl mx-auto">
        <header className="text-center mb-10">
          <h1 className="text-4xl md:text-5xl font-bold text-gray-800 dark:text-white mb-4">
            Transcripción de Audio a Texto
          </h1>
          <p className="text-gray-600 dark:text-gray-300 text-lg">
            Sube archivos de audio y obtén la transcripción en texto
          </p>
        </header>

        <main>
          <AudioToText />
          <VoiceRecorder />
        </main>

        <footer className="mt-12 text-center text-gray-500 dark:text-gray-400 text-sm">
         
        </footer>
      </div>
    </div>
  );
}
