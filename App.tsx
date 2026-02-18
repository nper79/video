import React, { useState, useRef, useEffect, useCallback } from 'react';
import { VideoClip, TransitionType, BackgroundMusic, ZoomEffectType } from './types';
import { getVideoDuration, generateThumbnail, captureFrame } from './utils/videoUtils';
import { GeminiService } from './services/geminiService';

const TRANSITION_OPTIONS: { value: TransitionType, label: string, icon: string }[] = [
  { value: 'slide', label: 'Slide (Padrão)', icon: 'fa-arrow-right-long' },
  { value: 'none', label: 'Corte Seco', icon: 'fa-scissors' },
  { value: 'fade', label: 'Dissolver', icon: 'fa-droplet' },
  { value: 'ai-morph', label: 'IA Morph', icon: 'fa-wand-magic-sparkles' },
];

const ZOOM_OPTIONS: { value: ZoomEffectType, label: string, icon: string, desc: string }[] = [
  { value: 'none', label: 'Nenhum', icon: 'fa-ban', desc: 'Vídeo estático original.' },
  { value: 'slow_zoom', label: 'Slow Zoom', icon: 'fa-video', desc: 'Aproximação suave nos primeiros 3s (Ken Burns).' },
  { value: 'punch_in', label: 'Punch-in', icon: 'fa-bolt', desc: 'Salto repentino para close-up após 0.6s (Jump Cut).' },
];

const App: React.FC = () => {
  const [clips, setClips] = useState<VideoClip[]>([]);
  const [currentClipIndex, setCurrentClipIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isKeySelected, setIsKeySelected] = useState(false);
  const [aiTransitionUrls, setAiTransitionUrls] = useState<Record<string, string>>({});
  const [loadingMsg, setLoadingMsg] = useState('');
  const [playMode, setPlayMode] = useState<'normal' | 'transition'>('normal');
  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);
  const [bgMusic, setBgMusic] = useState<BackgroundMusic | null>(null);
  const [zoomScale, setZoomScale] = useState(1);
  
  const zoomTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const mainVideoRef = useRef<HTMLVideoElement>(null);
  const transitionVideoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const musicInputRef = useRef<HTMLInputElement>(null);

  const getAiStudio = () => (window as any).aistudio;

  useEffect(() => {
    const checkKey = async () => {
      const aistudio = getAiStudio();
      if (aistudio) {
        const hasKey = await aistudio.hasSelectedApiKey();
        setIsKeySelected(hasKey);
      }
    };
    checkKey();
  }, []);

  const handleSelectKey = async () => {
    const aistudio = getAiStudio();
    if (aistudio) {
      await aistudio.openSelectKey();
      setIsKeySelected(true);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return;
    setIsProcessing(true);
    setLoadingMsg("Analizando mídia...");

    const files = Array.from(e.target.files) as File[];
    const newClips: VideoClip[] = [];

    for (const file of files) {
      try {
        const duration = await getVideoDuration(file);
        const thumbnail = await generateThumbnail(file);
        const url = URL.createObjectURL(file);
        newClips.push({
          id: Math.random().toString(36).substr(2, 9),
          url,
          name: file.name,
          duration,
          thumbnail,
          file,
          transitionAfter: 'slide',
          zoomEffect: 'none'
        });
      } catch (err) {
        console.error("Falha ao importar clipe:", err);
      }
    }

    setClips(prev => [...prev, ...newClips]);
    setIsProcessing(false);
  };

  const handleMusicUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    setBgMusic({ url, name: file.name, volume: 0.4 });
  };

  const setClipZoomEffect = (index: number, type: ZoomEffectType) => {
    const newClips = [...clips];
    newClips[index].zoomEffect = type;
    setClips(newClips);
  };

  const generateAiTransition = async (index: number) => {
    if (!clips[index] || !clips[index + 1]) return;
    setIsProcessing(true);
    setLoadingMsg("Veo criando transição...");
    
    try {
      const startFrame = await captureFrame(clips[index].url, clips[index].duration - 0.2);
      const endFrame = await captureFrame(clips[index + 1].url, 0.2);
      const transitionUrl = await GeminiService.generateAITransition(startFrame, endFrame);
      setAiTransitionUrls(prev => ({ ...prev, [clips[index].id]: transitionUrl }));
    } catch (error: any) {
      if (error.message === "API_KEY_ERROR") handleSelectKey();
      else alert("Erro na geração: " + error.message);
    } finally {
      setIsProcessing(false);
    }
  };

  const updateClipTransition = (index: number, type: TransitionType) => {
    const newClips = [...clips];
    newClips[index].transitionAfter = type;
    setClips(newClips);
    
    if (type === 'ai-morph' && !aiTransitionUrls[newClips[index].id]) {
      generateAiTransition(index);
    }
  };

  const handleEnded = useCallback(() => {
    const currentClip = clips[currentClipIndex];
    if (currentClipIndex < clips.length - 1) {
      if (currentClip.transitionAfter === 'ai-morph' && aiTransitionUrls[currentClip.id]) {
        setPlayMode('transition');
      } else {
        setCurrentClipIndex(prev => prev + 1);
        setZoomScale(1);
      }
    } else {
      setIsPlaying(false);
      setCurrentClipIndex(0);
      setZoomScale(1);
      if (audioRef.current) audioRef.current.pause();
    }
  }, [currentClipIndex, clips, aiTransitionUrls]);

  const handleTransitionEnded = () => {
    setPlayMode('normal');
    setCurrentClipIndex(prev => prev + 1);
    setZoomScale(1);
  };

  // Main Effect for handling Zoom Timing
  useEffect(() => {
    if (zoomTimeoutRef.current) clearTimeout(zoomTimeoutRef.current);

    if (isPlaying && playMode === 'normal' && mainVideoRef.current) {
      mainVideoRef.current.play().catch(() => {});
      
      const clip = clips[currentClipIndex];
      
      // Reset scale initially for every new clip or play start
      setZoomScale(1);

      if (clip?.zoomEffect === 'slow_zoom') {
         // Ken Burns: Smooth zoom to 1.5 over 3s
         // Delay slightly to ensure browser registers scale(1) before animating
         zoomTimeoutRef.current = setTimeout(() => {
            setZoomScale(1.5); 
         }, 100);
      } else if (clip?.zoomEffect === 'punch_in') {
         // Punch In: Jump Cut to 1.6 after 0.6s
         zoomTimeoutRef.current = setTimeout(() => {
            setZoomScale(1.6);
         }, 600);
      }

      if (audioRef.current) {
        const prevDuration = clips.slice(0, currentClipIndex).reduce((acc, c) => acc + c.duration, 0);
        audioRef.current.currentTime = prevDuration;
        audioRef.current.play().catch(() => {});
      }
    } else {
        // When paused or stopped, reset zoom
        setZoomScale(1);
        if (playMode === 'normal' && mainVideoRef.current) mainVideoRef.current.pause();
        if (audioRef.current) audioRef.current.pause();
    }

    return () => {
        if (zoomTimeoutRef.current) clearTimeout(zoomTimeoutRef.current);
    };
  }, [currentClipIndex, playMode, isPlaying, clips]); // Added clips to dependencies to react to effect changes

  const togglePlay = () => {
    if (clips.length === 0) return;
    // Just toggle state, useEffect handles video.play()/pause()
    setIsPlaying(!isPlaying);
  };

  const removeClip = (idx: number, e: React.MouseEvent) => {
    e.stopPropagation();
    const newClips = [...clips];
    newClips.splice(idx, 1);
    setClips(newClips);
    if (currentClipIndex >= newClips.length && newClips.length > 0) {
      setCurrentClipIndex(newClips.length - 1);
    } else if (newClips.length === 0) {
      setCurrentClipIndex(0);
      setIsPlaying(false);
    }
  };

  const onDragStart = (idx: number) => setDraggedIdx(idx);
  const onDragOver = (e: React.DragEvent, idx: number) => {
    e.preventDefault();
    if (draggedIdx === null || draggedIdx === idx) return;
    const newClips = [...clips];
    const item = newClips[draggedIdx];
    newClips.splice(draggedIdx, 1);
    newClips.splice(idx, 0, item);
    setClips(newClips);
    setDraggedIdx(idx);
    if (currentClipIndex === draggedIdx) setCurrentClipIndex(idx);
    else if (currentClipIndex === idx) setCurrentClipIndex(draggedIdx);
  };

  const detectFaceZoom = async (index: number) => {
    const clip = clips[index];
    if (!clip) return;
    setIsProcessing(true);
    setLoadingMsg("Rastreando rosto...");
    try {
      const frame = await captureFrame(clip.url, clip.duration / 2);
      const coords = await GeminiService.detectFace(frame);
      if (coords) {
        const newClips = [...clips];
        newClips[index].faceZoom = { enabled: true, coords };
        setClips(newClips);
      } else {
        alert("Nenhum rosto claro detectado.");
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsProcessing(false);
    }
  };

  const activeClip = clips[currentClipIndex];
  const shouldSlideIn = currentClipIndex > 0 && clips[currentClipIndex - 1].transitionAfter === 'slide' && playMode === 'normal';

  // Calculate transform logic based on effect type
  const getTransformStyle = () => {
    const origin = activeClip?.faceZoom?.coords 
        ? `${activeClip.faceZoom.coords.x}% ${activeClip.faceZoom.coords.y}%` 
        : 'center center';
    
    if (activeClip?.zoomEffect === 'slow_zoom') {
        return {
            transition: 'transform 3s ease-out',
            transform: `scale(${zoomScale})`,
            transformOrigin: origin,
            opacity: playMode === 'transition' ? 0 : 1
        };
    }
    
    if (activeClip?.zoomEffect === 'punch_in') {
        return {
            transition: 'none', // Instant jump for Punch In
            transform: `scale(${zoomScale})`,
            transformOrigin: origin,
            opacity: playMode === 'transition' ? 0 : 1
        };
    }

    // None
    return {
        transition: 'transform 0.3s ease-out', // Generic smooth reset
        transform: 'scale(1)',
        transformOrigin: origin,
        opacity: playMode === 'transition' ? 0 : 1
    };
  };

  return (
    <div className="min-h-screen bg-[#000] text-gray-100 flex flex-col font-sans selection:bg-purple-500/30">
      {/* Navbar Minimalista */}
      <nav className="h-14 px-6 flex items-center justify-between border-b border-white/5 bg-black/50 backdrop-blur-xl z-[100]">
        <div className="flex items-center gap-3">
          <div className="w-7 h-7 bg-white text-black rounded-lg flex items-center justify-center shadow-[0_0_15px_rgba(255,255,255,0.3)]">
            <i className="fa-solid fa-photo-film text-xs"></i>
          </div>
          <span className="text-sm font-bold tracking-tighter uppercase">Collage Maker AI</span>
        </div>
        
        <div className="flex items-center gap-4">
          <button 
            onClick={() => musicInputRef.current?.click()} 
            className={`text-[10px] font-black px-4 py-1.5 rounded-full border transition-all flex items-center gap-2 ${bgMusic ? 'bg-blue-500/10 border-blue-500/30 text-blue-400' : 'bg-white/5 border-white/10 text-gray-400 hover:bg-white/10'}`}
          >
            <i className="fa-solid fa-music"></i>
            {bgMusic ? bgMusic.name.toUpperCase() : 'MÚSICA DE FUNDO'}
          </button>
          <input type="file" ref={musicInputRef} onChange={handleMusicUpload} accept="audio/*" className="hidden" />
          
          <button onClick={() => fileInputRef.current?.click()} className="text-xs font-bold px-5 py-1.5 bg-white text-black rounded-lg hover:scale-105 active:scale-95 transition-all shadow-xl shadow-white/5">
            IMPORTAR VIDEOS
          </button>
          <input type="file" ref={fileInputRef} onChange={handleFileUpload} multiple accept="video/*" className="hidden" />
        </div>
      </nav>

      <div className="flex-1 flex overflow-hidden">
        {/* Preview Engine */}
        <main className="flex-1 bg-black flex items-center justify-center p-8 relative overflow-hidden">
          <div className="w-full max-w-5xl aspect-video rounded-2xl overflow-hidden bg-[#0a0a0a] shadow-2xl ring-1 ring-white/5 relative group">
            {/* Wrapper for Slide Animation */}
            <div className={`w-full h-full ${shouldSlideIn ? 'animate-slide-in' : ''}`}>
                <video 
                ref={mainVideoRef}
                key={activeClip?.id} 
                src={activeClip?.url}
                className="w-full h-full object-contain"
                style={getTransformStyle()}
                onEnded={handleEnded}
                playsInline
                />
            </div>

            {playMode === 'transition' && (
              <video 
                ref={transitionVideoRef}
                src={aiTransitionUrls[activeClip?.id]}
                className="absolute inset-0 w-full h-full object-contain z-10"
                onEnded={handleTransitionEnded}
                autoPlay
                playsInline
              />
            )}

            {bgMusic && <audio ref={audioRef} src={bgMusic.url} loop />}

            {/* Playback Controls Overlay */}
            {clips.length > 0 && (
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-all duration-500 flex items-center justify-center z-20">
                <div className="flex items-center gap-10">
                  <button onClick={() => {setCurrentClipIndex(Math.max(0, currentClipIndex - 1)); setZoomScale(1);}} className="text-xl text-gray-400 hover:text-white transition-colors"><i className="fa-solid fa-backward-step"></i></button>
                  <button onClick={togglePlay} className="w-16 h-16 bg-white text-black rounded-full flex items-center justify-center text-2xl hover:scale-110 active:scale-95 transition-all">
                    <i className={`fa-solid ${isPlaying ? 'fa-pause' : 'fa-play ml-1'}`}></i>
                  </button>
                  <button onClick={() => {setCurrentClipIndex(Math.min(clips.length - 1, currentClipIndex + 1)); setZoomScale(1);}} className="text-xl text-gray-400 hover:text-white transition-colors"><i className="fa-solid fa-forward-step"></i></button>
                </div>
              </div>
            )}

            {isProcessing && (
              <div className="absolute inset-0 bg-black/90 backdrop-blur-xl flex flex-col items-center justify-center z-50 p-12 text-center">
                <div className="relative mb-8">
                  <div className="w-20 h-20 border-2 border-purple-500/20 border-t-purple-500 rounded-full animate-spin"></div>
                </div>
                <h3 className="text-lg font-black uppercase tracking-[0.2em] text-purple-400">{loadingMsg}</h3>
              </div>
            )}
          </div>
        </main>

        {/* Inspector Panel */}
        <aside className="w-80 bg-[#050505] border-l border-white/5 p-8 flex flex-col gap-10 overflow-y-auto z-50">
          <div className="space-y-1">
            <h3 className="text-[10px] font-black text-gray-600 uppercase tracking-widest">Edição do Módulo</h3>
            <p className="text-xs font-bold text-gray-300 truncate">{activeClip ? activeClip.name : 'Nenhum vídeo selecionado'}</p>
          </div>

          {activeClip && (
            <>
              {/* Efeitos de Movimento Section */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                   <label className="text-[10px] font-black text-gray-500 uppercase tracking-widest">Movimento (Zoom & Punch-in)</label>
                   {activeClip.faceZoom?.enabled && <span className="text-[8px] text-green-400 bg-green-900/20 px-1 rounded">Rosto Detectado</span>}
                </div>
                
                {/* Face Detection Trigger */}
                {!activeClip.faceZoom?.enabled && (
                    <button 
                      onClick={() => detectFaceZoom(currentClipIndex)}
                      className="w-full py-2 px-3 rounded-lg border border-white/5 bg-white/5 text-[10px] text-gray-400 hover:bg-white/10 flex items-center justify-center gap-2 mb-2"
                    >
                        <i className="fa-solid fa-face-viewfinder"></i> Detectar Rosto para Melhor Foco
                    </button>
                )}

                <div className="grid grid-cols-1 gap-2">
                    {ZOOM_OPTIONS.map((opt) => (
                        <button
                            key={opt.value}
                            onClick={() => setClipZoomEffect(currentClipIndex, opt.value)}
                            className={`flex flex-col gap-1 p-3 rounded-xl border transition-all text-left ${activeClip.zoomEffect === opt.value ? 'bg-purple-600/20 border-purple-500/50 text-white' : 'bg-transparent border-transparent text-gray-500 hover:bg-white/5'}`}
                        >
                            <div className="flex items-center gap-3">
                                <div className={`w-6 h-6 rounded-full flex items-center justify-center ${activeClip.zoomEffect === opt.value ? 'bg-purple-500 text-white' : 'bg-white/10 text-gray-600'}`}>
                                    <i className={`fa-solid ${opt.icon} text-[10px]`}></i>
                                </div>
                                <span className="text-[11px] font-bold uppercase">{opt.label}</span>
                            </div>
                            <span className="text-[9px] opacity-50 pl-9">{opt.desc}</span>
                        </button>
                    ))}
                </div>
              </div>

              {/* Transições Section */}
              <div className="space-y-4 pt-4 border-t border-white/5">
                <label className="text-[10px] font-black text-gray-500 uppercase tracking-widest">Transição para Próximo</label>
                <div className="grid grid-cols-1 gap-2.5">
                  {TRANSITION_OPTIONS.map(opt => (
                    <button
                      key={opt.value}
                      disabled={currentClipIndex === clips.length - 1}
                      onClick={() => updateClipTransition(currentClipIndex, opt.value)}
                      className={`flex items-center gap-4 p-4 rounded-xl border transition-all text-[11px] font-bold ${activeClip.transitionAfter === opt.value ? 'bg-white/10 border-white/20 text-white shadow-lg shadow-white/5' : 'bg-transparent border-transparent text-gray-600 hover:text-gray-300 hover:bg-white/5'} disabled:opacity-10`}
                    >
                      <i className={`fa-solid ${opt.icon} w-5 text-center`}></i>
                      <span className="uppercase tracking-tighter">{opt.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
        </aside>
      </div>

      {/* Timeline */}
      <footer className="h-64 bg-[#050505] border-t border-white/5 flex flex-col shadow-2xl">
        <div className="h-10 px-8 flex items-center justify-between border-b border-white/5 bg-black/40">
          <div className="flex items-center gap-10">
            <span className="text-[10px] font-black text-gray-500 uppercase tracking-[0.2em]">Linha do Tempo</span>
            {bgMusic && (
              <div className="flex items-center gap-4 pl-10 border-l border-white/5">
                <i className="fa-solid fa-music text-[10px] text-blue-500"></i>
                <input 
                  type="range" min="0" max="1" step="0.1" 
                  value={bgMusic.volume} 
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    setBgMusic({...bgMusic, volume: v});
                    if (audioRef.current) audioRef.current.volume = v;
                  }}
                  className="w-20 h-1 appearance-none bg-white/10 rounded-full accent-blue-500 cursor-pointer"
                />
              </div>
            )}
          </div>
          <span className="text-[10px] font-mono text-gray-600">{clips.length} CLIPES</span>
        </div>

        <div className="flex-1 flex items-center gap-4 overflow-x-auto px-12 no-scrollbar py-6">
          {clips.map((clip, idx) => (
            <div 
              key={clip.id}
              draggable
              onDragStart={() => onDragStart(idx)}
              onDragOver={(e) => onDragOver(e, idx)}
              onClick={() => {setCurrentClipIndex(idx); setZoomScale(1);}}
              className={`relative flex-shrink-0 group cursor-grab active:cursor-grabbing transition-all duration-300 ${draggedIdx === idx ? 'opacity-30' : 'opacity-100'}`}
            >
              <button 
                onClick={(e) => removeClip(idx, e)}
                className="absolute -top-2 -right-2 w-6 h-6 bg-red-600 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all z-50 hover:bg-red-500 shadow-md"
              >
                <i className="fa-solid fa-xmark text-[10px]"></i>
              </button>

              <div className={`h-32 rounded-xl overflow-hidden border-2 flex flex-col p-2 bg-[#0a0a0a] transition-all duration-300 ${currentClipIndex === idx ? 'border-purple-500 w-48' : 'border-white/5 w-36 hover:border-white/20'}`}>
                <div className="flex-1 w-full rounded-lg overflow-hidden relative group">
                  <img src={clip.thumbnail} className="w-full h-full object-cover transition-all" />
                  <div className="absolute top-2 left-2 px-1.5 py-0.5 bg-black/60 backdrop-blur-md rounded text-[8px] font-black border border-white/10">#{idx + 1}</div>
                  
                  {/* Indicators for effects */}
                  <div className="absolute top-2 right-2 flex gap-1">
                    {clip.zoomEffect === 'slow_zoom' && (
                        <div className="p-1 bg-purple-500/80 backdrop-blur-md rounded shadow-lg">
                           <i className="fa-solid fa-video text-white text-[8px]"></i>
                        </div>
                    )}
                    {clip.zoomEffect === 'punch_in' && (
                        <div className="p-1 bg-yellow-500/80 backdrop-blur-md rounded shadow-lg">
                           <i className="fa-solid fa-bolt text-white text-[8px]"></i>
                        </div>
                    )}
                  </div>
                </div>
                <div className="mt-2 px-1 flex flex-col gap-1 overflow-hidden">
                  <p className={`text-[9px] font-bold uppercase truncate ${currentClipIndex === idx ? 'text-white' : 'text-gray-500'}`}>{clip.name}</p>
                  <div className="flex items-center justify-between">
                    <span className="text-[8px] font-mono text-gray-600">{clip.duration.toFixed(1)}s</span>
                    {clip.transitionAfter !== 'none' && (
                      <i className={`fa-solid ${TRANSITION_OPTIONS.find(o => o.value === clip.transitionAfter)?.icon} text-[8px] text-gray-500`}></i>
                    )}
                  </div>
                </div>
              </div>
              
              {idx < clips.length - 1 && (
                <div className={`absolute -right-3 top-1/2 -translate-y-1/2 w-4 h-4 rounded-full z-20 border-2 transition-all flex items-center justify-center ${clips[idx].transitionAfter !== 'none' ? 'bg-purple-600 border-purple-500' : 'bg-black border-white/10'}`}>
                </div>
              )}
            </div>
          ))}

          {clips.length === 0 && (
            <div className="flex-1 h-32 border-2 border-dashed border-white/5 rounded-2xl flex flex-col items-center justify-center gap-2 text-gray-700 hover:bg-white/[0.01] transition-all">
              <i className="fa-solid fa-plus text-lg opacity-30"></i>
              <span className="text-[9px] font-black uppercase tracking-widest opacity-40">Adicionar</span>
            </div>
          )}
        </div>
      </footer>
    </div>
  );
};

export default App;