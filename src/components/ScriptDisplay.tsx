import React, { useState, useMemo } from 'react';
import { Copy, Sparkles, Edit3, Loader2, Undo2, Redo2, Eye, EyeOff } from 'lucide-react';
import { diffWords } from 'diff';
import {
  countSpokenWords,
  estimateDurationSecondsFromWords,
  getLanguageOption,
  getTargetWordRange,
  type LanguageId,
  type ProductId,
} from '@/lib/workflowConfig';

interface ScriptDisplayProps {
  script: {
    topic?: string;
    template?: string;
    hookType?: string;
    severity?: string;
    wordCount?: number;
    estimatedDuration?: string;
    hasCTA?: boolean;
    fullScript: string;
  };
  targetDuration: number;
  product: ProductId;
  language: LanguageId;
  initialRevisionPrompt?: string;
  onConsumeRevisionPrompt?: () => void;
  onScriptUpdate?: (newScriptText: string) => void;
}

export default function ScriptDisplay({
  script,
  targetDuration,
  product,
  language,
  initialRevisionPrompt,
  onConsumeRevisionPrompt,
  onScriptUpdate,
}: ScriptDisplayProps) {
  const [history, setHistory] = useState<string[]>([script.fullScript || '']);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [editValue, setEditValue] = useState(script.fullScript || '');
  const [revisionPrompt, setRevisionPrompt] = useState(initialRevisionPrompt || '');
  const [isRevising, setIsRevising] = useState(false);
  const [showDiff, setShowDiff] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const languageOption = useMemo(() => getLanguageOption(language), [language]);
  const wordRange = useMemo(
    () => getTargetWordRange(targetDuration, language),
    [targetDuration, language]
  );
  const liveWordCount = useMemo(() => countSpokenWords(editValue), [editValue]);
  const liveEstimatedSeconds = useMemo(
    () => estimateDurationSecondsFromWords(liveWordCount, language),
    [liveWordCount, language]
  );
  const isInWordRange = liveWordCount >= wordRange.min && liveWordCount <= wordRange.max;

  const diffResult = useMemo(() => {
    if (!showDiff) return [];
    return diffWords(history[0], editValue);
  }, [showDiff, history, editValue]);

  const pushToHistory = (newText: string) => {
    const newHistory = history.slice(0, historyIndex + 1);
    newHistory.push(newText);
    setHistory(newHistory);
    setHistoryIndex(newHistory.length - 1);
    setEditValue(newText);
    if (onScriptUpdate) onScriptUpdate(newText);
  };

  const handleUndo = () => {
    if (historyIndex > 0) {
      const newIndex = historyIndex - 1;
      setHistoryIndex(newIndex);
      setEditValue(history[newIndex]);
      if (onScriptUpdate) onScriptUpdate(history[newIndex]);
    }
  };

  const handleRedo = () => {
    if (historyIndex < history.length - 1) {
      const newIndex = historyIndex + 1;
      setHistoryIndex(newIndex);
      setEditValue(history[newIndex]);
      if (onScriptUpdate) onScriptUpdate(history[newIndex]);
    }
  };

  const copyToClipboard = async () => {
    await navigator.clipboard.writeText(editValue);
    setFeedback('Copied script to clipboard.');
    setTimeout(() => setFeedback(null), 2500);
  };

  const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setEditValue(e.target.value);
    if (onScriptUpdate) {
      onScriptUpdate(e.target.value);
    }
  };

  const handleTextBlur = () => {
    if (editValue !== history[historyIndex]) {
      pushToHistory(editValue);
    }
  };

  const callReviseAPI = async (promptText: string) => {
    if (!promptText.trim()) return;
    setIsRevising(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/revise-script', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          script: editValue,
          prompt: promptText,
          targetDuration,
          product,
          language,
        }),
      });
      const data = await res.json();
      if (data.success) {
        pushToHistory(data.revisedScript);
        setRevisionPrompt('');
        if (onConsumeRevisionPrompt) onConsumeRevisionPrompt();
        setFeedback('Script updated to match your revision.');
        setTimeout(() => setFeedback(null), 3000);
      } else {
        setFeedback('Revision failed: ' + (data.error || 'Unknown error'));
      }
    } catch (err: unknown) {
      setFeedback('Error: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setIsRevising(false);
    }
  };

  const handleManualRevise = () => {
    callReviseAPI(revisionPrompt);
  };

  const handleAutoEnhance = () => {
    callReviseAPI(
      `Please auto-enhance this script. Make it more punchy, engaging, and clear while keeping all facts intact and staying strictly within ${wordRange.min}-${wordRange.max} spoken words for a ${targetDuration}-second video.`
    );
  };

  return (
    <div className="w-full mx-auto space-y-4 duration-500">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-lg font-bold text-[#0b2e33]">Script Editor</h3>
          <div className="flex flex-wrap items-center gap-3 mt-1.5 text-sm text-[#4b6b6f]">
            <span>
              <strong className="text-[#0b2e33]">Language:</strong> {languageOption.label}
            </span>
            <span>
              <strong className="text-[#0b2e33]">Target:</strong> {targetDuration}s ({wordRange.min}–{wordRange.max} words)
            </span>
            <span
              className={`px-2 py-0.5 rounded-md border text-xs font-semibold ${
                isInWordRange
                  ? 'bg-[#e6efef] text-[#0f4c52] border-[#8eb0b0]'
                  : 'bg-amber-50 text-amber-800 border-amber-300'
              }`}
            >
              {liveWordCount} words · ~{liveEstimatedSeconds}s est.
            </span>
            {script.template && (
              <span>
                <strong className="text-[#0b2e33]">Template:</strong> {script.template}
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleUndo}
            disabled={historyIndex === 0}
            className="flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-[#e8efee] text-[#0b2e33] border border-[#b9c9c7] rounded-lg transition-all text-sm font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
            title="Undo"
          >
            <Undo2 size={15} /> Undo
          </button>
          <button
            onClick={handleRedo}
            disabled={historyIndex >= history.length - 1}
            className="flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-[#e8efee] text-[#0b2e33] border border-[#b9c9c7] rounded-lg transition-all text-sm font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
            title="Redo"
          >
            <Redo2 size={15} /> Redo
          </button>
          <button
            onClick={() => setShowDiff(!showDiff)}
            className={`flex items-center gap-1.5 px-3 py-2 border rounded-lg transition-all text-sm font-semibold ${
              showDiff
                ? 'bg-[#f4fce3] text-[#3f6212] border-[#84cc16]'
                : 'bg-white hover:bg-[#e8efee] text-[#0b2e33] border-[#b9c9c7]'
            }`}
            title="Toggle Visual Changes"
          >
            {showDiff ? <EyeOff size={15} /> : <Eye size={15} />}
            {showDiff ? 'Hide Changes' : 'Show Changes'}
          </button>
          <button
            onClick={copyToClipboard}
            className="flex items-center gap-1.5 px-4 py-2 bg-[#e6efef] hover:bg-[#d6e5e5] text-[#0b2e33] border border-[#8eb0b0] rounded-lg transition-all font-semibold text-sm"
          >
            <Copy size={15} /> Copy
          </button>
        </div>
      </div>

      {feedback && (
        <div className="text-xs px-3 py-2 rounded-lg bg-[#e6efef] border border-[#8eb0b0] text-[#0b2e33] font-medium">
          {feedback}
        </div>
      )}

      <div className="bg-[#f4f6f5] border border-[#d8e1e0] rounded-xl relative overflow-hidden flex flex-col h-[460px]">
        {isRevising && (
          <div className="absolute inset-0 bg-white/80 backdrop-blur-sm z-10 flex flex-col items-center justify-center">
            <Loader2 className="animate-spin text-[#0f4c52] w-10 h-10 mb-3" />
            <p className="text-[#0b2e33] font-bold text-base">Revising your script...</p>
          </div>
        )}

        {showDiff ? (
          <div className="flex-1 w-full p-6 bg-white text-[#0b2e33] overflow-y-auto font-mono text-sm sm:text-base leading-relaxed whitespace-pre-wrap">
            {diffResult.map((part, index) => {
              if (part.added) {
                return (
                  <span key={index} className="bg-[#e8fbc0] text-[#1a2e05] px-1 rounded">
                    {part.value}
                  </span>
                );
              }
              if (part.removed) {
                return (
                  <span key={index} className="bg-red-100 text-red-800 line-through px-1 rounded">
                    {part.value}
                  </span>
                );
              }
              return <span key={index}>{part.value}</span>;
            })}
          </div>
        ) : (
          <textarea
            value={editValue}
            onChange={handleTextChange}
            onBlur={handleTextBlur}
            className="flex-1 w-full p-6 bg-white text-[#0b2e33] placeholder-[#7c9497] focus:outline-none resize-none font-mono text-sm sm:text-base leading-relaxed"
            placeholder="Your script will appear here..."
          />
        )}

        {/* Integrated AI Toolbar */}
        <div className="p-4 bg-[#e6efef] border-t border-[#c5d6d6] flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
          <div className="flex-1 relative">
            <input
              type="text"
              value={revisionPrompt}
              onChange={(e) => setRevisionPrompt(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleManualRevise()}
              placeholder={`Ask AI to revise (keeps ~${targetDuration}s / ${wordRange.min}–${wordRange.max} words)`}
              className="w-full bg-white border border-[#b9c9c7] text-sm rounded-lg pl-4 pr-10 py-3 text-[#0b2e33] placeholder-[#7c9497] outline-none focus:border-[#84cc16] focus:ring-2 focus:ring-[#b6f500]/40"
            />
            <button
              onClick={handleManualRevise}
              disabled={!revisionPrompt.trim() || isRevising}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#4b6b6f] hover:text-[#0f4c52] disabled:opacity-40 transition-colors"
              aria-label="Submit revision"
            >
              <Edit3 size={18} />
            </button>
          </div>
          <button
            onClick={handleAutoEnhance}
            disabled={isRevising}
            className="flex items-center justify-center gap-2 px-6 py-3 bg-[#0b2e33] hover:bg-[#0f4c52] text-[#b6f500] font-bold rounded-lg transition-all shadow-sm disabled:opacity-50"
          >
            <Sparkles size={16} /> Auto Enhance
          </button>
        </div>
      </div>
    </div>
  );
}
