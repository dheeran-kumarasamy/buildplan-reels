"use client";

import { useState, useCallback } from "react";
import ScriptDisplay from "@/components/ScriptDisplay";
import {
  Sparkles,
  Loader2,
  UserCheck,
  ArrowRight,
  Edit3,
  Info,
  Video,
  Mic,
  Settings,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Layers,
  Cpu,
} from "lucide-react";
import {
  PRODUCTS,
  LANGUAGES,
  AVATAR_ENGINES,
  DURATION_PRESETS,
  MIN_CUSTOM_DURATION,
  MAX_CUSTOM_DURATION,
  clampDuration,
  getTargetWordRange,
  getAvatarEngineOption,
  getLanguageOption,
  getProductOption,
  getBrollTimingBounds,
  type ProductId,
  type LanguageId,
  type AvatarVersion,
  type DurationVariance,
} from "@/lib/workflowConfig";

interface TopicSuggestion {
  topic: string;
  reasoning?: {
    perfectForYou?: string[] | string;
    audienceWantsThis?: string;
  };
  primaryTemplate?: string;
  secondaryTemplate?: string | null;
  templateReasoning?: string;
  hookType?: string;
  closeType?: string;
  suggestedDuration?: string;
}

interface GeneratedScript {
  topic?: string;
  template?: string;
  hookType?: string;
  severity?: string;
  wordCount?: number;
  estimatedDuration?: string;
  hasCTA?: boolean;
  fullScript: string;
}

interface AudioTimestamp {
  text: string;
  start: number;
  end: number;
  marker?: string;
}

interface BrollClip {
  start_second?: number;
  end_second?: number;
  start?: number;
  end?: number;
  duration_seconds?: number;
  media_type?: string;
  scene?: string;
  veo_prompt?: string;
  prompt?: string;
}

// UI views mapped onto the 10-step workflow:
// 1=Product, 2=Avatar, 3=Topic+Duration (Steps 3 & 4 together),
// 4=Edit & Approve Script (Step 6, entered via Step 5 generation),
// 5=Voice Narration (Step 7), 6=B-Roll Settings (Step 8),
// 7=B-Roll Plan (Step 9), 8=Final Video (Step 10)
type Stage = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

const WORKFLOW_STEPS = [
  { num: 1, label: "Product", stage: 1 as Stage },
  { num: 2, label: "Avatar", stage: 2 as Stage },
  { num: 3, label: "Topic", stage: 3 as Stage },
  { num: 4, label: "Duration", stage: 3 as Stage },
  { num: 5, label: "Script", stage: 3 as Stage },
  { num: 6, label: "Edit", stage: 4 as Stage },
  { num: 7, label: "Voice", stage: 5 as Stage },
  { num: 8, label: "B-Roll", stage: 6 as Stage },
  { num: 9, label: "Plan", stage: 7 as Stage },
  { num: 10, label: "Video", stage: 8 as Stage },
];

const EXCEL_TEMPLATES = [
  "Myth vs Fact",
  "The 3 Mistakes",
  "Behind the Scenes",
  "Case Study / Transformation",
  "Quick Hack / DIY",
  "Warning / Red Flag",
  "Q&A Session",
];

const AVATAR_LOOKS = ["Casual", "Site", "Formal", "Studio"];
const AVATAR_PERSONAS: Record<ProductId, string> = {
  buildohub: "Construction Procurement & Civil Engineering Specialist",
  planohub: "Architect & Project Planning Lead",
};
const BROLL_OPTIONS = ["Minimal", "Standard", "High"];

const TEMPLATE_PREVIEWS: Record<string, { desc: string; videoUrl: string }> = {
  "Myth vs Fact": {
    desc: "Fast-paced hooks, busting a common misconception, ending with the clear truth.",
    videoUrl: "/myth.mp4",
  },
  "The 3 Mistakes": {
    desc: "Engaging format calling out 3 common mistakes.",
    videoUrl: "/3 mistake.mp4",
  },
  "Behind the Scenes": {
    desc: "Vlog style showing real-world perspective.",
    videoUrl: "/bts.mp4",
  },
  "Case Study / Transformation": {
    desc: "Story-led transformation with high-stakes hook.",
    videoUrl: "/patient transformation.mp4",
  },
  "Quick Hack / DIY": {
    desc: "Fast, actionable takeaway for immediate use.",
    videoUrl: "/quick hack.mp4",
  },
  "Warning / Red Flag": {
    desc: "Serious, cautionary tone teaching a critical lesson.",
    videoUrl: "/warning-preview.mp4",
  },
  "Q&A Session": {
    desc: "Friendly, direct answer to a common question.",
    videoUrl: "/qa-preview.mp4",
  },
};

export default function Home() {
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [stage, setStage] = useState<Stage>(1);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Step 1: Product & Language Selection
  const [selectedProduct, setSelectedProduct] = useState<ProductId>("buildohub");
  const [selectedLanguage, setSelectedLanguage] = useState<LanguageId>("en");

  // Step 2: Avatar Engine Selection (3 / 4 / 5 / 6)
  const [selectedAvatarVersion, setSelectedAvatarVersion] = useState<AvatarVersion>("6");

  // Steps 3 & 4: Topic + Duration Selection (shown together BEFORE script generation)
  const [topicMode, setTopicMode] = useState<"suggested" | "custom">("suggested");
  const [topic, setTopic] = useState("");
  const [suggestedTopics, setSuggestedTopics] = useState<TopicSuggestion[]>([]);
  const [isGeneratingTopics, setIsGeneratingTopics] = useState(false);
  const [targetDuration, setTargetDuration] = useState<number>(45);
  const [isCustomDuration, setIsCustomDuration] = useState(false);
  const [customDurationInput, setCustomDurationInput] = useState("45");
  const [confirmedTopics, setConfirmedTopics] = useState<Record<string, boolean>>({});
  const [manualOverrides, setManualOverrides] = useState<Record<string, string>>({});
  const [showTemplateDropdown, setShowTemplateDropdown] = useState<Record<string, boolean>>({});
  const [previewTemplateModal, setPreviewTemplateModal] = useState<string | null>(null);

  // Steps 5 & 6: Script Generation & Approval
  const [isGeneratingScript, setIsGeneratingScript] = useState(false);
  const [finalScript, setFinalScript] = useState<GeneratedScript | null>(null);
  const [scriptInstanceId, setScriptInstanceId] = useState(0);
  const [scriptApproved, setScriptApproved] = useState(false);
  const [queuedRevisionPrompt, setQueuedRevisionPrompt] = useState<string | undefined>(undefined);
  const [revisionPromptKey, setRevisionPromptKey] = useState(0);

  // Step 7: Voice Narration + Actual Duration Check
  const [isGeneratingAudio, setIsGeneratingAudio] = useState(false);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioTimestamps, setAudioTimestamps] = useState<AudioTimestamp[] | null>(null);
  const [actualAudioDuration, setActualAudioDuration] = useState<number | null>(null);
  const [durationVariance, setDurationVariance] = useState<DurationVariance | null>(null);
  const [durationMismatchApproved, setDurationMismatchApproved] = useState(false);

  // Step 8: B-Roll Settings (no duration selector here!)
  const [selectedAvatarLook, setSelectedAvatarLook] = useState("Casual");
  const [brollFrequency, setBrollFrequency] = useState("Standard");
  const [editorInstructions, setEditorInstructions] = useState("");

  // Step 9: B-Roll Plan
  const [isGeneratingBrollPlan, setIsGeneratingBrollPlan] = useState(false);
  const [brollPlan, setBrollPlan] = useState<BrollClip[] | null>(null);
  const [ctaCutoffSecond, setCtaCutoffSecond] = useState<number | null>(null);

  // Step 10: Final Video (HeyGen Avatar + FFmpeg Assembly)
  const [isGeneratingAvatar, setIsGeneratingAvatar] = useState(false);
  const [avatarVideoUrl, setAvatarVideoUrl] = useState<string | null>(null);
  const [isAssembling, setIsAssembling] = useState(false);
  const [finalAssembledVideoUrl, setFinalAssembledVideoUrl] = useState<string | null>(null);
  const [assemblySummary, setAssemblySummary] = useState<{
    usedBrollCount?: number;
    totalBrollCount?: number;
  } | null>(null);

  const activeProduct = getProductOption(selectedProduct);
  const activeLanguage = getLanguageOption(selectedLanguage);
  const activeAvatarEngine = getAvatarEngineOption(selectedAvatarVersion);
  const wordRange = getTargetWordRange(targetDuration, selectedLanguage);
  const activeStepNumber =
    stage === 1
      ? 1
      : stage === 2
        ? 2
        : stage === 3
          ? isGeneratingScript
            ? 5
            : topic.trim()
              ? 4
              : 3
          : stage === 4
            ? 6
            : stage === 5
              ? 7
              : stage === 6
                ? 8
                : stage === 7
                  ? 9
                  : 10;

  const handleGenerateTopics = useCallback(
    async (customQuery = "") => {
      setIsGeneratingTopics(true);
      setErrorMessage(null);
      try {
        const params = new URLSearchParams();
        if (customQuery.trim()) params.set("query", customQuery.trim());
        params.set("product", selectedProduct);
        params.set("language", selectedLanguage);
        params.set("duration", String(targetDuration));
        const res = await fetch(`/api/generate-topic?${params.toString()}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to generate topics");
        setSuggestedTopics(data.topics || []);
      } catch (err: unknown) {
        setErrorMessage(err instanceof Error ? err.message : "Error generating topics");
      } finally {
        setIsGeneratingTopics(false);
      }
    },
    [selectedProduct, selectedLanguage, targetDuration]
  );

  const enterTopicStage = () => {
    setStage(3);
    if (suggestedTopics.length === 0 && !isGeneratingTopics) {
      void handleGenerateTopics();
    }
  };

  const selectPresetDuration = (sec: number) => {
    setIsCustomDuration(false);
    setTargetDuration(sec);
    setCustomDurationInput(String(sec));
  };

  const applyCustomDuration = (raw: string) => {
    setCustomDurationInput(raw);
    const parsed = parseInt(raw, 10);
    if (Number.isFinite(parsed)) {
      setTargetDuration(clampDuration(parsed, targetDuration));
    }
  };

  const resetDownstreamFromScript = () => {
    setScriptApproved(false);
    setAudioUrl(null);
    setAudioTimestamps(null);
    setActualAudioDuration(null);
    setDurationVariance(null);
    setDurationMismatchApproved(false);
    setBrollPlan(null);
    setCtaCutoffSecond(null);
    setAvatarVideoUrl(null);
    setFinalAssembledVideoUrl(null);
    setAssemblySummary(null);
  };

  const handleGenerateScript = async () => {
    const cleanTopic = topic.trim();
    if (!cleanTopic) {
      setErrorMessage("Please select a suggested topic or enter a custom topic first.");
      return;
    }

    setIsGeneratingScript(true);
    setErrorMessage(null);
    try {
      const selectedTopicObj = suggestedTopics.find((t) => t.topic === cleanTopic);
      let templateToUse = "Auto";
      if (manualOverrides[cleanTopic]) {
        templateToUse = manualOverrides[cleanTopic];
      } else if (selectedTopicObj?.primaryTemplate) {
        templateToUse = selectedTopicObj.secondaryTemplate
          ? `${selectedTopicObj.primaryTemplate} + ${selectedTopicObj.secondaryTemplate}`
          : selectedTopicObj.primaryTemplate;
      }

      // 1. Generate base English script strictly targeting selected duration & product
      const engPayload: Record<string, unknown> = {
        topic: cleanTopic,
        targetDuration,
        product: selectedProduct,
        language: selectedLanguage,
      };
      if (templateToUse !== "Auto") engPayload.forceTemplate = templateToUse;

      const resEng = await fetch("/api/generate-english", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(engPayload),
      });
      const dataEng = await resEng.json();
      if (!resEng.ok) throw new Error(dataEng.error || "English script generation failed");

      // 2. Skip translation step when pure English is selected; otherwise adapt to chosen language
      let nextScript: GeneratedScript;
      if (selectedLanguage === "en") {
        nextScript = {
          topic: cleanTopic,
          template: dataEng.chosenTemplate || templateToUse,
          wordCount: dataEng.wordCount,
          estimatedDuration: dataEng.estimatedDuration,
          hasCTA: true,
          fullScript: dataEng.englishScript,
        };
      } else {
        const resAdapted = await fetch("/api/generate-hinglish", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            topic: cleanTopic,
            englishScript: dataEng.englishScript,
            targetDuration,
            product: selectedProduct,
            language: selectedLanguage,
          }),
        });
        const dataAdapted = await resAdapted.json();
        if (!resAdapted.ok) {
          throw new Error(dataAdapted.error || `${activeLanguage.label} script adaptation failed`);
        }
        nextScript = dataAdapted.script;
      }

      resetDownstreamFromScript();
      setFinalScript(nextScript);
      setScriptInstanceId((id) => id + 1);
      setStage(4);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : "Script generation failed");
    } finally {
      setIsGeneratingScript(false);
    }
  };

  const handleGenerateAudio = async () => {
    if (!finalScript?.fullScript) return;
    setIsGeneratingAudio(true);
    setErrorMessage(null);
    setDurationMismatchApproved(false);
    setBrollPlan(null);
    setAvatarVideoUrl(null);
    setFinalAssembledVideoUrl(null);

    try {
      const audioRes = await fetch("/api/generate-audio", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: finalScript.fullScript,
          targetDuration,
          language: selectedLanguage,
          globalSpeed: 1.0,
        }),
      });
      const audioData = await audioRes.json();
      if (!audioRes.ok) throw new Error(audioData.error || "Audio generation failed");

      setAudioUrl(audioData.audioUrl);
      setAudioTimestamps(audioData.timestamps || null);
      setActualAudioDuration(
        typeof audioData.actualDuration === "number" ? audioData.actualDuration : null
      );
      setDurationVariance(audioData.durationVariance || null);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : "Audio generation failed");
    } finally {
      setIsGeneratingAudio(false);
    }
  };

  const handleAdjustScriptForDuration = () => {
    const direction = durationVariance?.direction === "over" ? "Shorten" : "Expand";
    const actualText = actualAudioDuration ? `${actualAudioDuration}s` : "the current length";
    setQueuedRevisionPrompt(
      `${direction} this script so the spoken narration matches the ${targetDuration}-second target duration (${wordRange.min}–${wordRange.max} words). The last audio read ${actualText}. Preserve key points and natural pacing.`
    );
    setRevisionPromptKey((k) => k + 1);
    setScriptApproved(false);
    setStage(4);
  };

  const handleGenerateBrollPlan = async () => {
    if (!finalScript?.fullScript) return;
    setIsGeneratingBrollPlan(true);
    setErrorMessage(null);
    setBrollPlan(null);

    try {
      const res = await fetch("/api/generate-broll-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          script: finalScript.fullScript,
          audioUrl,
          timestamps: audioTimestamps,
          actualDuration: actualAudioDuration ?? targetDuration,
          targetDuration,
          brollFrequency,
          editorInstructions,
          product: selectedProduct,
          language: selectedLanguage,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "B-roll plan generation failed");
      }
      setBrollPlan(data.plan || []);
      setCtaCutoffSecond(typeof data.ctaCutoffSecond === "number" ? data.ctaCutoffSecond : null);
      setStage(7);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : "B-roll planning failed");
    } finally {
      setIsGeneratingBrollPlan(false);
    }
  };

  const handleGenerateAvatarVideo = async () => {
    if (!audioUrl) return;
    setIsGeneratingAvatar(true);
    setErrorMessage(null);
    setAvatarVideoUrl(null);
    setFinalAssembledVideoUrl(null);

    try {
      const res = await fetch("/api/generate-avatar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          audioUrl,
          selectedAvatar: selectedAvatarLook,
          product: selectedProduct,
          avatarEngine: activeAvatarEngine.engineType,
          targetDuration,
          actualDuration: actualAudioDuration ?? targetDuration,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Avatar generation failed");
      setAvatarVideoUrl(data.avatarVideoUrl);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : "Avatar generation failed");
    } finally {
      setIsGeneratingAvatar(false);
    }
  };

  const handleAssembleFinalVideo = async () => {
    if (!avatarVideoUrl || !brollPlan) return;
    setIsAssembling(true);
    setErrorMessage(null);
    setFinalAssembledVideoUrl(null);
    setAssemblySummary(null);

    try {
      const res = await fetch("/api/assemble-video", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          avatarVideoUrl,
          brollPlan,
          targetDuration,
          actualDuration: actualAudioDuration ?? targetDuration,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Video assembly failed");
      setFinalAssembledVideoUrl(data.finalVideoUrl);
      setAssemblySummary({
        usedBrollCount: data.usedBrollCount,
        totalBrollCount: data.totalBrollCount,
      });
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : "Video assembly failed");
    } finally {
      setIsAssembling(false);
    }
  };

  const handleResetProject = () => {
    setStage(1);
    setTopic("");
    setSuggestedTopics([]);
    setConfirmedTopics({});
    setManualOverrides({});
    setFinalScript(null);
    setErrorMessage(null);
    resetDownstreamFromScript();
  };

  if (!isLoggedIn) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="glass-card p-12 max-w-md w-full text-center space-y-6 shadow-2xl">
          <div className="mx-auto w-20 h-20 bg-primary/20 rounded-full flex items-center justify-center mb-6 border border-primary/40">
            <UserCheck size={32} className="text-primary" />
          </div>
          <h1 className="text-3xl font-bold text-white">Welcome Back</h1>
          <p className="text-gray-400">Log in to the Reel Generation Engine</p>
          <button
            onClick={() => setIsLoggedIn(true)}
            className="w-full py-4 bg-primary hover:bg-primary-hover text-white rounded-lg font-bold transition-all shadow-[0_0_20px_rgba(99,102,241,0.4)]"
          >
            Log In
          </button>
        </div>
      </div>
    );
  }

  const effectiveBrollDuration = actualAudioDuration ?? targetDuration;
  const brollBounds = getBrollTimingBounds(effectiveBrollDuration);
  const canProceedFromVoice =
    Boolean(audioUrl) && (!durationVariance?.isMaterial || durationMismatchApproved);

  return (
    <main className="min-h-screen py-10 px-4 sm:px-6 lg:px-8 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4 mb-8">
        <div>
          <h1 className="text-4xl font-extrabold text-white tracking-tight">
            Ohub <span className="gradient-text">Reels</span>
          </h1>
          <p className="text-gray-400 text-sm mt-1">
            Product → Avatar → Topic & Duration → Script → Voice → B-Roll → Final Video
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="px-3 py-1.5 rounded-full bg-indigo-950/60 text-indigo-200 border border-indigo-500/30 font-semibold">
            {activeProduct?.name}
          </span>
          <span className="px-3 py-1.5 rounded-full bg-indigo-950/60 text-indigo-200 border border-indigo-500/30 font-semibold">
            {activeLanguage.shortLabel}
          </span>
          <span className="px-3 py-1.5 rounded-full bg-indigo-950/60 text-indigo-200 border border-indigo-500/30 font-semibold">
            {activeAvatarEngine.label} ({activeAvatarEngine.engineType})
          </span>
          <span className="px-3 py-1.5 rounded-full bg-primary/20 text-indigo-100 border border-primary/40 font-semibold flex items-center gap-1">
            <Clock size={12} /> Target: {targetDuration}s
          </span>
          {actualAudioDuration !== null && (
            <span className="px-3 py-1.5 rounded-full bg-green-900/30 text-green-300 border border-green-700/50 font-semibold">
              Audio: {actualAudioDuration}s
            </span>
          )}
        </div>
      </div>

      {/* 10-Step Workflow Stepper */}
      <div className="mb-8 overflow-x-auto pb-2">
        <div className="flex items-center justify-between min-w-[680px] relative px-2">
          <div className="absolute top-4 left-4 right-4 h-0.5 bg-gray-800 -z-10" />
          <div
            className="absolute top-4 left-4 h-0.5 bg-primary -z-10 transition-all duration-300"
            style={{ width: `calc(${((activeStepNumber - 1) / 9) * 100}% - 16px)` }}
          />
          {WORKFLOW_STEPS.map((item) => {
            const isActive = item.num === activeStepNumber;
            const isComplete = item.num < activeStepNumber;
            return (
              <div key={item.num} className="flex flex-col items-center gap-1.5">
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs transition-all ${
                    isActive
                      ? "bg-primary text-white shadow-[0_0_12px_rgba(99,102,241,0.6)]"
                      : isComplete
                        ? "bg-primary/80 text-white"
                        : "bg-gray-900 text-gray-500 border border-gray-700"
                  }`}
                >
                  {item.num}
                </div>
                <span
                  className={`text-[11px] font-semibold ${
                    isActive ? "text-white" : isComplete ? "text-indigo-300" : "text-gray-600"
                  }`}
                >
                  {item.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Inline Error Banner */}
      {errorMessage && (
        <div className="mb-6 p-4 rounded-xl bg-red-950/50 border border-red-500/40 text-red-200 flex items-start justify-between gap-4">
          <div className="flex items-start gap-2 text-sm">
            <AlertTriangle size={18} className="text-red-400 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
          <button
            onClick={() => setErrorMessage(null)}
            className="text-red-300 hover:text-white text-xs font-semibold shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* STEP 1: SELECT PRODUCT & LANGUAGE */}
      {stage === 1 && (
        <div className="glass-card p-8 max-w-4xl mx-auto space-y-8">
          <div className="space-y-4">
            <div>
              <h2 className="text-2xl font-bold text-white flex items-center gap-2">
                <Layers className="text-primary" /> 1. Select Product & Video Language
              </h2>
              <p className="text-sm text-gray-400 mt-1">
                Choose the product profile and narration language upfront — this controls topics, script, word count, voice, and captions.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {PRODUCTS.map((product) => {
                const isSelected = selectedProduct === product.id;
                return (
                  <button
                    key={product.id}
                    type="button"
                    onClick={() => {
                      if (selectedProduct !== product.id) {
                        setSelectedProduct(product.id);
                        setTopic("");
                        setSuggestedTopics([]);
                        setConfirmedTopics({});
                        setManualOverrides({});
                        setFinalScript(null);
                        resetDownstreamFromScript();
                      }
                    }}
                    className={`p-6 rounded-xl border text-left transition-all ${
                      isSelected
                        ? "bg-primary/20 border-primary shadow-[0_0_15px_rgba(99,102,241,0.3)]"
                        : "bg-gray-900/50 border-gray-700 hover:border-gray-500"
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xl font-bold text-white">{product.name}</span>
                      {isSelected && <CheckCircle2 size={20} className="text-primary" />}
                    </div>
                    <p className="text-xs text-gray-400">{product.tagline}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-3 pt-6 border-t border-gray-800">
            <h3 className="text-lg font-bold text-white">Video Language</h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              {LANGUAGES.map((lang) => {
                const isSelected = selectedLanguage === lang.id;
                return (
                  <button
                    key={lang.id}
                    type="button"
                    onClick={() => {
                      if (selectedLanguage !== lang.id) {
                        setSelectedLanguage(lang.id);
                        setSuggestedTopics([]);
                        setFinalScript(null);
                        resetDownstreamFromScript();
                      }
                    }}
                    className={`p-4 rounded-xl border text-left transition-all ${
                      isSelected
                        ? "bg-primary/20 border-primary shadow-[0_0_12px_rgba(99,102,241,0.3)]"
                        : "bg-gray-900/50 border-gray-700 hover:border-gray-500"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <span className="text-sm font-bold text-white">{lang.shortLabel}</span>
                      {isSelected && <CheckCircle2 size={15} className="text-primary shrink-0" />}
                    </div>
                    <p className="text-[11px] text-gray-400">{lang.description}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              onClick={() => setStage(2)}
              className="px-8 py-3 bg-primary hover:bg-primary-hover text-white rounded-lg font-bold flex items-center gap-2 transition-all"
            >
              Next: Select Avatar <ArrowRight size={18} />
            </button>
          </div>
        </div>
      )}

      {/* STEP 2: SELECT AVATAR (3 / 4 / 5 / 6) */}
      {stage === 2 && (
        <div className="glass-card p-8 max-w-4xl mx-auto space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-2xl font-bold text-white flex items-center gap-2">
                <Cpu className="text-primary" /> 2. Select Avatar Engine
              </h2>
              <p className="text-sm text-gray-400 mt-1">
                Maps directly to HeyGen rendering engine (3 / 4 / 5 / 6) used during final video generation.
              </p>
            </div>
            <button
              onClick={() => setStage(1)}
              className="text-sm px-4 py-2 bg-gray-800 hover:bg-gray-700 rounded-lg text-white"
            >
              Back
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {AVATAR_ENGINES.map((engine) => {
              const isSelected = selectedAvatarVersion === engine.version;
              return (
                <button
                  key={engine.version}
                  type="button"
                  onClick={() => setSelectedAvatarVersion(engine.version)}
                  className={`p-5 rounded-xl border text-left transition-all flex flex-col gap-2 ${
                    isSelected
                      ? "bg-primary/20 border-primary shadow-[0_0_15px_rgba(99,102,241,0.3)]"
                      : "bg-gray-900/50 border-gray-700 hover:border-gray-500"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-2xl font-extrabold text-white">{engine.version}</span>
                    <span className="text-xs px-2 py-0.5 rounded bg-black/40 border border-gray-700 text-indigo-300 font-semibold">
                      {engine.rateLabel}
                    </span>
                  </div>
                  <div className="text-sm font-bold text-white">{engine.label}</div>
                  <div className="text-[11px] font-mono text-gray-400">{engine.engineType}</div>
                  <p className="text-xs text-gray-400 mt-1">{engine.description}</p>
                </button>
              );
            })}
          </div>
          <div className="flex justify-end pt-2">
            <button
              onClick={enterTopicStage}
              className="px-8 py-3 bg-primary hover:bg-primary-hover text-white rounded-lg font-bold flex items-center gap-2 transition-all"
            >
              Next: Topic & Duration <ArrowRight size={18} />
            </button>
          </div>
        </div>
      )}

      {/* STEPS 3, 4 & 5: TOPIC + DURATION SIDE-BY-SIDE -> GENERATE SCRIPT */}
      {stage === 3 && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left: Topic Selection (Step 3) */}
          <div className="lg:col-span-2 glass-card p-7 space-y-6">
            <div className="flex flex-wrap justify-between items-center gap-3">
              <div>
                <h2 className="text-2xl font-bold text-white flex items-center gap-2">
                  <Sparkles className="text-primary" /> 3. Select or Enter Topic
                </h2>
                <p className="text-xs text-gray-400 mt-1">
                  Showing topics tailored for <strong className="text-indigo-300">{activeProduct?.name}</strong>
                  {activeProduct?.tagline ? ` — ${activeProduct.tagline}` : ""}.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setStage(2)}
                  className="text-xs px-3 py-2 bg-gray-800 hover:bg-gray-700 rounded-lg text-white"
                >
                  Back
                </button>
                {topicMode === "suggested" && (
                  <button
                    type="button"
                    onClick={() => handleGenerateTopics()}
                    disabled={isGeneratingTopics}
                    className="flex items-center gap-2 text-xs px-4 py-2 bg-indigo-900/40 text-indigo-200 hover:bg-indigo-900/60 rounded-lg transition-colors disabled:opacity-50 border border-primary/30"
                  >
                    {isGeneratingTopics ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                    Refresh {activeProduct?.name} Topics
                  </button>
                )}
              </div>
            </div>

            {/* Explicit Suggested vs Custom Topic Toggle */}
            <div className="grid grid-cols-2 gap-2 p-1 bg-black/40 border border-gray-800 rounded-xl">
              <button
                type="button"
                onClick={() => setTopicMode("suggested")}
                className={`py-2.5 px-4 rounded-lg text-sm font-semibold transition-all flex items-center justify-center gap-2 ${
                  topicMode === "suggested"
                    ? "bg-primary text-white shadow"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                <Sparkles size={15} /> Suggested Topics
              </button>
              <button
                type="button"
                onClick={() => setTopicMode("custom")}
                className={`py-2.5 px-4 rounded-lg text-sm font-semibold transition-all flex items-center justify-center gap-2 ${
                  topicMode === "custom"
                    ? "bg-primary text-white shadow"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                <Edit3 size={15} /> Custom Topic
              </button>
            </div>

            {topicMode === "custom" ? (
              <div className="space-y-4 bg-black/30 border border-gray-800 rounded-xl p-5">
                <div>
                  <label className="block text-sm font-semibold text-white mb-2">
                    Enter your custom {activeProduct?.name} topic
                  </label>
                  <textarea
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder={`e.g., How ${activeProduct?.name} helps teams avoid delays and cost overruns`}
                    rows={3}
                    className="w-full px-4 py-3 bg-black/50 border border-gray-700 rounded-lg focus:ring-2 focus:ring-primary text-white placeholder-gray-500 outline-none text-base resize-none"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs text-gray-400">
                    {topic.trim()
                      ? `Ready to generate a ${targetDuration}s script (${wordRange.min}–${wordRange.max} words).`
                      : "Type a topic above, then click Generate Script on the right."}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setTopicMode("suggested");
                      void handleGenerateTopics(topic);
                    }}
                    disabled={!topic.trim() || isGeneratingTopics}
                    className="text-xs px-3 py-2 bg-indigo-900/40 hover:bg-indigo-900/70 text-indigo-200 border border-primary/30 rounded-lg disabled:opacity-40"
                  >
                    Get 3 AI Angles for This Topic
                  </button>
                </div>
              </div>
            ) : suggestedTopics.length > 0 ? (
              <div className="grid grid-cols-1 gap-4">
                {suggestedTopics.map((item, idx) => {
                  const isSelected = topic === item.topic;
                  return (
                    <div
                      key={idx}
                      className={`flex flex-col gap-3 p-5 rounded-xl border transition-all cursor-pointer ${
                        isSelected
                          ? "bg-primary/20 border-primary shadow-[0_0_15px_rgba(99,102,241,0.3)]"
                          : "bg-indigo-950/30 border-gray-700 hover:border-gray-500"
                      }`}
                      onClick={() => setTopic(item.topic)}
                    >
                      <div className="flex justify-between items-start gap-4">
                        <div className="flex-1 space-y-2">
                          <h3 className="text-white font-bold text-base leading-snug">{item.topic}</h3>
                          {item.primaryTemplate && (
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs bg-indigo-900/50 text-indigo-300 px-2 py-1 rounded-md border border-indigo-700/50 flex items-center gap-1">
                                <Video size={12} /> {manualOverrides[item.topic] || item.primaryTemplate}
                                {item.secondaryTemplate && !manualOverrides[item.topic]
                                  ? ` + ${item.secondaryTemplate}`
                                  : ""}
                              </span>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setPreviewTemplateModal(manualOverrides[item.topic] || item.primaryTemplate || null);
                                }}
                                className="text-xs text-indigo-300 hover:text-white underline"
                              >
                                View sample
                              </button>
                            </div>
                          )}
                        </div>
                        {item.reasoning && (
                          <div className="group relative" onClick={(e) => e.stopPropagation()}>
                            <Info size={18} className="text-gray-400 hover:text-primary cursor-help" />
                            <div className="absolute right-0 top-6 w-72 p-4 bg-gray-900 border border-gray-700 rounded-lg shadow-2xl opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all z-20 text-xs space-y-2">
                              <div>
                                <strong className="text-indigo-300 block mb-1">Why perfect?</strong>
                                {Array.isArray(item.reasoning.perfectForYou) ? (
                                  <ul className="list-disc pl-4 text-gray-300 space-y-1">
                                    {item.reasoning.perfectForYou.map((pt, i) => (
                                      <li key={i}>{pt}</li>
                                    ))}
                                  </ul>
                                ) : (
                                  <p className="text-gray-300">{item.reasoning.perfectForYou}</p>
                                )}
                              </div>
                              <div>
                                <strong className="text-green-400 block mb-1">Why audience wants this?</strong>
                                <p className="text-gray-300">{item.reasoning.audienceWantsThis}</p>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>

                      {isSelected && (
                        <div className="pt-3 border-t border-gray-700/80 space-y-3" onClick={(e) => e.stopPropagation()}>
                          <p className="text-xs text-indigo-200 italic">
                            <span className="text-gray-400 not-italic">Reason:</span> {item.templateReasoning || "N/A"}
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {!confirmedTopics[item.topic] ? (
                              <>
                                <button
                                  onClick={() =>
                                    setConfirmedTopics((prev) => ({ ...prev, [item.topic]: true }))
                                  }
                                  className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-md text-xs font-medium"
                                >
                                  Confirm Template
                                </button>
                                <button
                                  onClick={() =>
                                    setShowTemplateDropdown((prev) => ({
                                      ...prev,
                                      [item.topic]: !prev[item.topic],
                                    }))
                                  }
                                  className="px-3 py-1.5 bg-gray-800 hover:bg-gray-700 text-gray-300 border border-gray-600 rounded-md text-xs font-medium"
                                >
                                  Change Template
                                </button>
                              </>
                            ) : (
                              <span className="px-3 py-1 bg-green-900/30 text-green-400 border border-green-800/50 rounded-md text-xs font-medium flex items-center gap-1.5">
                                <UserCheck size={14} /> Template Confirmed
                              </span>
                            )}
                          </div>
                          {showTemplateDropdown[item.topic] && !confirmedTopics[item.topic] && (
                            <div className="flex gap-2">
                              <select
                                value={manualOverrides[item.topic] || item.primaryTemplate || ""}
                                onChange={(e) =>
                                  setManualOverrides((prev) => ({
                                    ...prev,
                                    [item.topic]: e.target.value,
                                  }))
                                }
                                className="flex-1 bg-black/50 border border-gray-600 text-xs rounded-md p-2 text-white outline-none"
                              >
                                {EXCEL_TEMPLATES.map((t) => (
                                  <option key={t} value={t}>
                                    {t}
                                  </option>
                                ))}
                              </select>
                              <button
                                onClick={() =>
                                  setConfirmedTopics((prev) => ({ ...prev, [item.topic]: true }))
                                }
                                className="px-3 py-1.5 bg-indigo-600 text-white rounded-md text-xs"
                              >
                                Apply
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="py-10 text-center text-gray-500 text-sm">
                {isGeneratingTopics ? "Generating topic suggestions..." : "No suggestions loaded yet. Enter a custom topic above or click Refresh Topics."}
              </div>
            )}
          </div>

          {/* Right: Duration Selector (Step 4) + Generate Script (Step 5) */}
          <div className="glass-card p-7 flex flex-col justify-between gap-6 h-fit lg:sticky lg:top-6">
            <div className="space-y-5">
              <div>
                <h2 className="text-xl font-bold text-white flex items-center gap-2">
                  <Clock className="text-primary" /> 4. Video Duration
                </h2>
                <p className="text-xs text-gray-400 mt-1">
                  Selected upfront to control script length, voice timing check, B-roll plan, and final render.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {DURATION_PRESETS.map((sec) => {
                  const isSelected = !isCustomDuration && targetDuration === sec;
                  const range = getTargetWordRange(sec, selectedLanguage);
                  return (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => selectPresetDuration(sec)}
                      className={`p-3 rounded-xl border text-left transition-all ${
                        isSelected
                          ? "bg-primary/20 border-primary shadow-[0_0_12px_rgba(99,102,241,0.3)]"
                          : "bg-gray-900/50 border-gray-700 hover:border-gray-500"
                      }`}
                    >
                      <div className="text-lg font-extrabold text-white">{sec}s</div>
                      <div className="text-[11px] text-gray-400">
                        {range.min}–{range.max} words
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsCustomDuration(true);
                    setCustomDurationInput(String(targetDuration));
                  }}
                  className={`w-full py-2 px-3 rounded-lg border text-xs font-semibold transition-all ${
                    isCustomDuration
                      ? "bg-primary/20 border-primary text-white"
                      : "bg-gray-900/50 border-gray-700 text-gray-300 hover:border-gray-500"
                  }`}
                >
                  Custom Duration ({MIN_CUSTOM_DURATION}–{MAX_CUSTOM_DURATION}s)
                </button>
                {isCustomDuration && (
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={MIN_CUSTOM_DURATION}
                      max={MAX_CUSTOM_DURATION}
                      value={customDurationInput}
                      onChange={(e) => applyCustomDuration(e.target.value)}
                      onBlur={() => setCustomDurationInput(String(targetDuration))}
                      className="flex-1 bg-black/50 border border-gray-600 rounded-lg px-3 py-2 text-white text-sm outline-none focus:ring-1 focus:ring-primary"
                    />
                    <span className="text-xs text-gray-400">seconds</span>
                  </div>
                )}
              </div>

              {/* Guideline Summary */}
              <div className="bg-black/40 border border-gray-800 rounded-xl p-4 space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="text-gray-400">Language</span>
                  <span className="text-white font-bold">{activeLanguage.label}</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-gray-400">Selected duration</span>
                  <span className="text-white font-bold">{targetDuration} seconds</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-gray-400">Target narration</span>
                  <span className="text-indigo-300 font-bold">
                    {wordRange.min}–{wordRange.max} words
                  </span>
                </div>
                <p className="text-[11px] text-gray-500 pt-1 border-t border-gray-800">
                  Actual duration is measured after voice generation and adjusted if it drifts materially (&gt;±15% or ±5s).
                </p>
              </div>
            </div>

            <button
              onClick={handleGenerateScript}
              disabled={isGeneratingScript || !topic.trim()}
              className="w-full py-4 bg-primary hover:bg-primary-hover text-white rounded-xl font-bold flex justify-center items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed transition-all shadow-[0_0_18px_rgba(99,102,241,0.35)]"
            >
              {isGeneratingScript ? (
                <>
                  <Loader2 className="animate-spin" size={18} />
                  Generating {targetDuration}s Script...
                </>
              ) : (
                <>
                  <ArrowRight size={18} />
                  5. Generate {targetDuration}s Script
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* STEP 6: EDIT & APPROVE SCRIPT */}
      {stage === 4 && finalScript && (
        <div className="glass-card p-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-800 pb-4">
            <div className="flex items-center gap-3">
              <Edit3 className="text-primary" />
              <h2 className="text-2xl font-bold text-white">6. Edit & Approve Script</h2>
            </div>
            <button
              onClick={() => setStage(3)}
              className="text-sm px-4 py-2 bg-gray-800 hover:bg-gray-700 rounded-lg text-white"
            >
              Back to Topic & Duration
            </button>
          </div>

          <ScriptDisplay
            key={`${scriptInstanceId}-${revisionPromptKey}`}
            script={finalScript}
            targetDuration={targetDuration}
            product={selectedProduct}
            language={selectedLanguage}
            initialRevisionPrompt={queuedRevisionPrompt}
            onConsumeRevisionPrompt={() => setQueuedRevisionPrompt(undefined)}
            onScriptUpdate={(newText) => {
              setScriptApproved(false);
              setFinalScript((prev) => (prev ? { ...prev, fullScript: newText } : prev));
            }}
          />

          <div className="pt-6 border-t border-gray-800 flex flex-col sm:flex-row justify-between items-center gap-4">
            <p className="text-xs text-gray-400">
              Approve the script for a <strong className="text-white">{targetDuration}s</strong> target before generating voice narration.
            </p>
            <button
              onClick={() => {
                setScriptApproved(true);
                setStage(5);
              }}
              className="w-full sm:w-auto px-8 py-4 bg-primary hover:bg-primary-hover text-white rounded-xl font-bold flex justify-center items-center gap-2 transition-all shadow-[0_0_20px_rgba(99,102,241,0.4)]"
            >
              <CheckCircle2 size={20} />
              Approve Script & Generate Voice
            </button>
          </div>
        </div>
      )}

      {/* STEP 7: VOICE NARRATION & ACTUAL DURATION CHECK */}
      {stage === 5 && (
        <div className="glass-card p-8 max-w-3xl mx-auto space-y-6">
          <div className="flex items-center justify-between border-b border-gray-800 pb-4">
            <div>
              <h2 className="text-2xl font-bold text-white flex items-center gap-2">
                <Mic className="text-primary" /> 7. Generate Voice Narration
              </h2>
              <p className="text-xs text-gray-400 mt-1">
                Script approved: {scriptApproved ? "Yes" : "Review"} · Target duration:{" "}
                <strong className="text-white">{targetDuration}s</strong> ({wordRange.min}–{wordRange.max} words)
              </p>
            </div>
            <button
              onClick={() => setStage(4)}
              className="text-sm px-4 py-2 bg-gray-800 hover:bg-gray-700 rounded-lg text-white"
            >
              Back to Script
            </button>
          </div>

          <button
            onClick={handleGenerateAudio}
            disabled={isGeneratingAudio}
            className="w-full py-4 bg-primary hover:bg-primary-hover text-white rounded-xl font-bold text-lg flex justify-center items-center gap-3 transition-all shadow-[0_0_20px_rgba(99,102,241,0.4)] disabled:opacity-50"
          >
            {isGeneratingAudio ? <Loader2 className="animate-spin" size={20} /> : <Mic size={20} />}
            {isGeneratingAudio ? "Generating Voice & Measuring Duration..." : audioUrl ? "Regenerate Voice Narration" : "Generate Voice Narration"}
          </button>

          {audioUrl && (
            <div className="space-y-5">
              <div className="bg-indigo-950/30 p-5 rounded-xl border border-indigo-500/20">
                <h3 className="text-white font-semibold mb-3 text-sm">Narration Playback</h3>
                <audio controls className="w-full" src={audioUrl}>
                  Your browser does not support the audio element.
                </audio>
              </div>

              {/* Actual vs Target Duration Check */}
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
                  <div className="text-xs text-gray-400">Selected Target</div>
                  <div className="text-2xl font-extrabold text-white mt-1">{targetDuration}s</div>
                </div>
                <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
                  <div className="text-xs text-gray-400">Actual Audio</div>
                  <div className="text-2xl font-extrabold text-indigo-300 mt-1">
                    {actualAudioDuration !== null ? `${actualAudioDuration}s` : "—"}
                  </div>
                </div>
                <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
                  <div className="text-xs text-gray-400">Variance</div>
                  <div
                    className={`text-2xl font-extrabold mt-1 ${
                      durationVariance?.isMaterial ? "text-amber-300" : "text-green-400"
                    }`}
                  >
                    {durationVariance
                      ? `${durationVariance.diffSeconds > 0 ? "+" : ""}${durationVariance.diffSeconds}s`
                      : "—"}
                  </div>
                </div>
              </div>

              {durationVariance?.isMaterial ? (
                <div className="p-5 rounded-xl bg-amber-950/40 border border-amber-500/40 space-y-4">
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="text-amber-400 shrink-0 mt-0.5" size={20} />
                    <div className="text-sm text-amber-100">
                      <strong>Duration differs materially from target.</strong> The generated narration is{" "}
                      <strong>{actualAudioDuration}s</strong> vs your <strong>{targetDuration}s</strong> target (
                      {durationVariance.diffSeconds > 0 ? "+" : ""}
                      {durationVariance.diffSeconds}s / {durationVariance.diffPercent > 0 ? "+" : ""}
                      {durationVariance.diffPercent}%, threshold ±{durationVariance.thresholdSeconds}s).
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <button
                      onClick={handleAdjustScriptForDuration}
                      className="px-4 py-2.5 bg-amber-500 hover:bg-amber-400 text-black font-bold rounded-lg text-sm"
                    >
                      Adjust Script to Match {targetDuration}s
                    </button>
                    {!durationMismatchApproved ? (
                      <button
                        onClick={() => setDurationMismatchApproved(true)}
                        className="px-4 py-2.5 bg-gray-800 hover:bg-gray-700 text-white border border-gray-600 font-semibold rounded-lg text-sm"
                      >
                        Approve & Proceed with {actualAudioDuration}s
                      </button>
                    ) : (
                      <span className="px-4 py-2.5 bg-green-900/30 text-green-300 border border-green-700/50 rounded-lg text-sm font-semibold flex items-center gap-2">
                        <CheckCircle2 size={16} /> Variance Approved
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-green-950/30 border border-green-700/40 text-green-300 text-sm flex items-center gap-2">
                  <CheckCircle2 size={18} /> Narration duration closely matches your selected {targetDuration}s target.
                </div>
              )}

              <div className="flex justify-end pt-2">
                <button
                  onClick={() => setStage(6)}
                  disabled={!canProceedFromVoice}
                  className="px-8 py-3.5 bg-primary hover:bg-primary-hover text-white rounded-xl font-bold flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  8. Configure B-Roll Settings <ArrowRight size={18} />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* STEP 8: CONFIGURE B-ROLL SETTINGS (NO DURATION SELECTOR HERE!) */}
      {stage === 6 && (
        <div className="glass-card p-8 max-w-4xl mx-auto space-y-8">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-800 pb-4">
            <div>
              <h2 className="text-2xl font-bold text-white flex items-center gap-2">
                <Settings className="text-primary" /> 8. Configure B-Roll Settings
              </h2>
              <p className="text-xs text-gray-400 mt-1">
                Duration is locked from Step 4. B-roll timing uses actual narration length ({effectiveBrollDuration}s, CTA cutoff at {brollBounds.lastClipLatestEnd}s).
              </p>
            </div>
            <button
              onClick={() => setStage(5)}
              className="text-sm px-4 py-2 bg-gray-800 hover:bg-gray-700 rounded-lg text-white"
            >
              Back to Voice
            </button>
          </div>

          {/* Read-only locked timing badge */}
          <div className="bg-black/40 border border-gray-800 rounded-xl p-4 flex flex-wrap gap-6 text-sm">
            <div>
              <span className="text-gray-400">Target duration (locked):</span>{" "}
              <strong className="text-white">{targetDuration}s</strong>
            </div>
            <div>
              <span className="text-gray-400">Actual narration:</span>{" "}
              <strong className="text-indigo-300">{effectiveBrollDuration}s</strong>
            </div>
            <div>
              <span className="text-gray-400">B-roll active window:</span>{" "}
              <strong className="text-green-300">0s – {brollBounds.lastClipLatestEnd}s</strong>
            </div>
          </div>

          <div className="space-y-6">
            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
                <h3 className="text-base font-bold text-white">Avatar Look Preset</h3>
                <span className="text-xs text-indigo-300">
                  {activeProduct?.name} — {AVATAR_PERSONAS[selectedProduct]}
                </span>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {AVATAR_LOOKS.map((look) => (
                  <button
                    key={look}
                    type="button"
                    onClick={() => setSelectedAvatarLook(look)}
                    className={`p-4 rounded-xl border text-center transition-all ${
                      selectedAvatarLook === look
                        ? "bg-primary/20 border-primary shadow-[0_0_15px_rgba(99,102,241,0.3)]"
                        : "bg-gray-800/40 border-gray-700 hover:border-gray-500"
                    }`}
                  >
                    <div
                      className={`w-16 h-16 mx-auto rounded-full mb-2 overflow-hidden border-2 ${
                        selectedAvatarLook === look ? "border-primary" : "border-indigo-900"
                      }`}
                    >
                      <img
                        src={`/avatars/${selectedProduct}/${look.toLowerCase()}.png`}
                        alt={`${activeProduct?.name ?? selectedProduct} ${look}`}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <span className="font-semibold text-gray-200 text-sm">{look}</span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <h3 className="text-base font-bold text-white mb-3">B-Roll Density</h3>
              <div className="flex gap-3">
                {BROLL_OPTIONS.map((freq) => (
                  <button
                    key={freq}
                    type="button"
                    onClick={() => setBrollFrequency(freq)}
                    className={`flex-1 py-3 rounded-lg border transition-all font-semibold text-sm ${
                      brollFrequency === freq
                        ? "bg-primary text-white border-primary"
                        : "bg-gray-800/40 text-gray-400 border-gray-700 hover:border-gray-500"
                    }`}
                  >
                    {freq}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <h3 className="text-base font-bold text-white mb-3">Creative Director / Editor Notes</h3>
              <textarea
                value={editorInstructions}
                onChange={(e) => setEditorInstructions(e.target.value)}
                placeholder="e.g., Emphasize close-ups on product actions, keep pacing snappy, hold final CTA on avatar only..."
                className="w-full bg-black/40 border border-gray-700 text-sm rounded-lg p-4 text-white outline-none focus:ring-1 focus:ring-primary h-28 resize-none"
              />
            </div>

            <button
              onClick={handleGenerateBrollPlan}
              disabled={isGeneratingBrollPlan}
              className="w-full py-4 bg-primary hover:bg-primary-hover text-white rounded-xl font-bold text-lg flex justify-center items-center gap-2 transition-all disabled:opacity-50"
            >
              {isGeneratingBrollPlan ? (
                <Loader2 className="animate-spin" size={20} />
              ) : (
                <Sparkles size={20} />
              )}
              {isGeneratingBrollPlan ? "Planning B-Roll Timeline..." : "9. Generate B-Roll Plan"}
            </button>
          </div>
        </div>
      )}

      {/* STEP 9: B-ROLL PLAN */}
      {stage === 7 && (
        <div className="glass-card p-8 max-w-4xl mx-auto space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-800 pb-4">
            <div>
              <h2 className="text-2xl font-bold text-white flex items-center gap-2">
                <Video className="text-primary" /> 9. B-Roll Plan Ready
              </h2>
              <p className="text-xs text-gray-400 mt-1">
                Mapped to actual voice duration ({effectiveBrollDuration}s) · Target: {targetDuration}s · CTA cutoff:{" "}
                {ctaCutoffSecond ?? brollBounds.lastClipLatestEnd}s · Density: {brollFrequency}
              </p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setStage(6)}
                className="text-sm px-4 py-2 bg-gray-800 hover:bg-gray-700 rounded-lg text-white"
              >
                Edit Settings
              </button>
              <button
                onClick={handleGenerateBrollPlan}
                disabled={isGeneratingBrollPlan}
                className="text-sm px-4 py-2 bg-indigo-900/50 hover:bg-indigo-900/80 border border-primary/30 rounded-lg text-indigo-200"
              >
                {isGeneratingBrollPlan ? "Regenerating..." : "Regenerate Plan"}
              </button>
            </div>
          </div>

          <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
            {(brollPlan || []).map((clip, i) => (
              <div key={i} className="bg-gray-900/70 p-4 rounded-xl border border-gray-800 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm text-indigo-300 font-bold">
                    Clip {i + 1}: {clip.start_second ?? clip.start}s – {clip.end_second ?? clip.end}s (
                    {clip.duration_seconds}s)
                  </span>
                  <span className="text-[11px] uppercase px-2 py-0.5 rounded bg-black/50 border border-gray-700 text-gray-300">
                    {clip.media_type || "video"}
                  </span>
                </div>
                {clip.scene && <p className="text-xs text-white">{clip.scene}</p>}
                <p className="text-xs text-gray-400 bg-black/40 p-2 rounded border border-gray-800/80">
                  {clip.veo_prompt || clip.prompt}
                </p>
              </div>
            ))}
            {(!brollPlan || brollPlan.length === 0) && (
              <div className="p-8 text-center text-gray-500 text-sm">
                No B-roll clips returned. Try regenerating or switching B-roll density.
              </div>
            )}
          </div>

          <div className="flex justify-end pt-2">
            <button
              onClick={() => setStage(8)}
              className="px-8 py-4 bg-primary hover:bg-primary-hover text-white rounded-xl font-bold flex items-center gap-2 transition-all"
            >
              10. Generate Final Video <ArrowRight size={18} />
            </button>
          </div>
        </div>
      )}

      {/* STEP 10: GENERATE FINAL VIDEO */}
      {stage === 8 && (
        <div className="glass-card p-8 max-w-5xl mx-auto space-y-8">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-800 pb-4">
            <div>
              <h2 className="text-2xl font-bold text-white flex items-center gap-2">
                <Sparkles className="text-green-400" /> 10. Generate Final Video
              </h2>
              <p className="text-xs text-gray-400 mt-1">
                Engine: <strong className="text-indigo-300">{activeAvatarEngine.label}</strong> ({activeAvatarEngine.engineType}) · Look:{" "}
                <strong className="text-white">{selectedAvatarLook}</strong> · Target:{" "}
                <strong className="text-white">{targetDuration}s</strong> · Narration:{" "}
                <strong className="text-indigo-300">{effectiveBrollDuration}s</strong>
              </p>
            </div>
            <button
              onClick={() => setStage(7)}
              className="text-sm px-4 py-2 bg-gray-800 hover:bg-gray-700 rounded-lg text-white"
            >
              Back to B-Roll Plan
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Avatar Render */}
            <div className="bg-gray-900/50 border border-gray-800 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold text-white">Avatar Video</h3>
                <span className="text-xs text-gray-400">{activeAvatarEngine.rateLabel}</span>
              </div>
              {avatarVideoUrl ? (
                <video src={avatarVideoUrl} controls className="w-full rounded-lg border border-gray-700" />
              ) : (
                <div className="p-8 bg-black/30 rounded-lg border border-dashed border-gray-700 text-center text-xs text-gray-500">
                  Render the HeyGen avatar video first, then assemble B-roll clips on top.
                </div>
              )}
              <button
                onClick={handleGenerateAvatarVideo}
                disabled={isGeneratingAvatar || !audioUrl}
                className="w-full py-3 bg-purple-600 hover:bg-purple-500 text-white rounded-lg font-bold flex justify-center items-center gap-2 disabled:opacity-50"
              >
                {isGeneratingAvatar ? <Loader2 className="animate-spin" size={18} /> : <Video size={18} />}
                {isGeneratingAvatar
                  ? "Rendering Avatar (up to 5 mins)..."
                  : avatarVideoUrl
                    ? "Re-render Avatar Video"
                    : "Render Avatar Video"}
              </button>
            </div>

            {/* Final Assembled Video */}
            <div className="bg-gray-900/50 border border-gray-800 rounded-xl p-5 space-y-4">
              <h3 className="text-lg font-bold text-white">Final Stitched Reel</h3>
              {finalAssembledVideoUrl ? (
                <>
                  <video
                    src={finalAssembledVideoUrl}
                    controls
                    className="w-full rounded-lg border border-gray-700"
                  />
                  {assemblySummary && (
                    <p className="text-xs text-green-300">
                      Applied {assemblySummary.usedBrollCount ?? 0} of {assemblySummary.totalBrollCount ?? 0} planned B-roll clips.
                    </p>
                  )}
                </>
              ) : (
                <div className="p-8 bg-black/30 rounded-lg border border-dashed border-gray-700 text-center text-xs text-gray-500">
                  Once the avatar video is ready, click assemble to generate and stitch all {brollPlan?.length || 0} B-roll clips.
                </div>
              )}
              <button
                onClick={handleAssembleFinalVideo}
                disabled={isAssembling || !avatarVideoUrl}
                className="w-full py-3 bg-green-600 hover:bg-green-500 text-white rounded-lg font-bold flex justify-center items-center gap-2 disabled:opacity-50"
              >
                {isAssembling ? <Loader2 className="animate-spin" size={18} /> : <Sparkles size={18} />}
                {isAssembling ? "Generating B-Roll & Stitching..." : "Assemble Final Video"}
              </button>
            </div>
          </div>

          <div className="pt-4 border-t border-gray-800 flex justify-center">
            <button
              onClick={handleResetProject}
              className="px-8 py-3 bg-white text-black hover:bg-gray-200 rounded-lg font-bold transition-colors"
            >
              Start New Reel Project
            </button>
          </div>
        </div>
      )}

      {/* Template Preview Modal */}
      {previewTemplateModal && TEMPLATE_PREVIEWS[previewTemplateModal] && (
        <div
          className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4"
          onClick={() => setPreviewTemplateModal(null)}
        >
          <div
            className="bg-gray-900 border border-gray-700 rounded-2xl p-6 max-w-md w-full shadow-2xl relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setPreviewTemplateModal(null)}
              className="absolute top-4 right-4 text-gray-400 hover:text-white bg-gray-800 rounded-full w-8 h-8 flex items-center justify-center"
            >
              ✕
            </button>
            <h3 className="text-xl font-bold text-white mb-2">{previewTemplateModal} Example</h3>
            <p className="text-sm text-gray-400 mb-4">{TEMPLATE_PREVIEWS[previewTemplateModal].desc}</p>
            <div className="aspect-[9/16] bg-black rounded-lg overflow-hidden border border-gray-800">
              <video
                src={TEMPLATE_PREVIEWS[previewTemplateModal].videoUrl}
                controls
                autoPlay
                muted
                loop
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
