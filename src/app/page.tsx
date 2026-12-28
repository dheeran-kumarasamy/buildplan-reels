"use client";

import { useState, useCallback } from "react";
import ScriptDisplay from "@/components/ScriptDisplay";
import {
  Sparkles,
  Loader2,
  UserCheck,
  ArrowLeft,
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
  const [maxStageReached, setMaxStageReached] = useState<Stage>(1);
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

  const goToStage = useCallback((next: Stage) => {
    setStage(next);
    setMaxStageReached((prev) => (next > prev ? next : prev));
  }, []);

  const enterTopicStage = () => {
    goToStage(3);
    if (suggestedTopics.length === 0 && !isGeneratingTopics) {
      void handleGenerateTopics();
    }
  };

  const canJumpToStep = (stepNum: number, targetStage: Stage): boolean => {
    if (targetStage === stage && stepNum !== 4 && stepNum !== 5) return false;
    if (stepNum <= 5) return true; // Steps 1-5 (Product, Avatar, Topic, Duration, Script) always reachable
    if (stepNum === 6) return Boolean(finalScript);
    if (stepNum === 7) return Boolean(finalScript) && (scriptApproved || maxStageReached >= 5);
    if (stepNum === 8) {
      return (
        Boolean(audioUrl) &&
        (!durationVariance?.isMaterial || durationMismatchApproved || maxStageReached >= 6)
      );
    }
    if (stepNum === 9) return Boolean(brollPlan) && maxStageReached >= 7;
    if (stepNum === 10) return Boolean(brollPlan) && maxStageReached >= 8;
    return false;
  };

  const handleStepClick = (stepNum: number, targetStage: Stage) => {
    if (!canJumpToStep(stepNum, targetStage)) return;
    if (targetStage === 3) {
      enterTopicStage();
      if (stepNum === 4) {
        setTimeout(() => {
          document.getElementById("duration-panel")?.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 60);
      } else if (stepNum === 5) {
        setTimeout(() => {
          document.getElementById("generate-script-btn")?.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 60);
      }
      return;
    }
    goToStage(targetStage);
    window.scrollTo({ top: 0, behavior: "smooth" });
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
    setMaxStageReached((prev) => (prev > 4 ? 4 : prev));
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
      goToStage(4);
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
    goToStage(4);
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
      goToStage(7);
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
    setMaxStageReached(1);
    setTopic("");
    setSuggestedTopics([]);
    setConfirmedTopics({});
    setManualOverrides({});
    setFinalScript(null);
    setErrorMessage(null);
    resetDownstreamFromScript();
    setMaxStageReached(1);
  };

  if (!isLoggedIn) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="glass-card p-10 sm:p-12 max-w-md w-full text-center space-y-6">
          <div className="mx-auto w-20 h-20 bg-[#f2f4ec] rounded-full flex items-center justify-center mb-2 border border-[#a8ae8a]">
            <UserCheck size={32} className="text-[#556b2f]" />
          </div>
          <div>
            <h1 className="text-3xl font-extrabold text-[#1e293b] tracking-tight">
              Ohub <span className="gradient-text">Reels</span>
            </h1>
            <p className="text-[#64748b] text-sm mt-2">
              Log in to the Buildohub &amp; Planohub Reel Engine
            </p>
          </div>
          <button
            onClick={() => setIsLoggedIn(true)}
            className="w-full py-3.5 bg-[#f97316] hover:bg-[#ea580c] text-white rounded-xl font-bold transition-all shadow-sm"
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

  const renderFooter = (rightContent?: React.ReactNode) => (
    <div className="pt-6 border-t border-[#e5e7eb] flex flex-wrap items-center justify-between gap-4">
      <button
        type="button"
        onClick={() => {
          if (stage > 1) {
            goToStage((stage - 1) as Stage);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }
        }}
        disabled={stage === 1}
        className="px-5 py-2.5 bg-white hover:bg-[#f1f5f9] text-[#1e293b] border border-[#cbd5e1] rounded-lg font-semibold text-sm flex items-center gap-2 transition-all disabled:opacity-35 disabled:cursor-not-allowed"
      >
        <ArrowLeft size={16} /> Back
      </button>
      <div className="flex flex-wrap items-center gap-3">{rightContent}</div>
    </div>
  );

  return (
    <main className="min-h-screen py-8 sm:py-10 px-4 sm:px-6 lg:px-8 max-w-6xl mx-auto">
      {/* Header */}
      <div className="max-w-5xl mx-auto flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4 mb-8">
        <div>
          <h1 className="text-4xl font-extrabold text-[#1e293b] tracking-tight">
            Ohub <span className="gradient-text">Reels</span>
          </h1>
          <p className="text-[#64748b] text-sm mt-1">
            Product → Avatar → Topic &amp; Duration → Script → Voice → B-Roll → Final Video
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="px-3 py-1.5 rounded-full bg-[#f2f4ec] text-[#556b2f] border border-[#a8ae8a]/70 font-semibold">
            {activeProduct?.name}
          </span>
          <span className="px-3 py-1.5 rounded-full bg-[#f2f4ec] text-[#556b2f] border border-[#a8ae8a]/70 font-semibold">
            {activeLanguage.shortLabel}
          </span>
          <span className="px-3 py-1.5 rounded-full bg-[#f1f5f9] text-[#1e293b] border border-[#cbd5e1] font-semibold">
            {activeAvatarEngine.label} ({activeAvatarEngine.engineType})
          </span>
          <span className="px-3 py-1.5 rounded-full bg-[#fff7ed] text-[#ea580c] border border-[#fed7aa] font-semibold flex items-center gap-1">
            <Clock size={12} /> Target: {targetDuration}s
          </span>
          {actualAudioDuration !== null && (
            <span className="px-3 py-1.5 rounded-full bg-green-50 text-green-700 border border-green-200 font-semibold">
              Audio: {actualAudioDuration}s
            </span>
          )}
        </div>
      </div>

      {/* 10-Step Clickable Workflow Stepper */}
      <div className="max-w-5xl mx-auto mb-8 overflow-x-auto pb-2">
        <div className="flex items-center justify-between min-w-[680px] relative px-2">
          <div className="absolute top-4 left-6 right-6 h-0.5 bg-[#e5e7eb] z-0" />
          <div
            className="absolute top-4 left-6 h-0.5 z-0 transition-all duration-300"
            style={{
              width: `calc(${((activeStepNumber - 1) / 9) * 100}% - 24px)`,
              background: "linear-gradient(90deg, #556b2f 0%, #f97316 100%)",
            }}
          />
          {WORKFLOW_STEPS.map((item) => {
            const isActive = item.num === activeStepNumber;
            const isComplete = item.num < activeStepNumber;
            const isClickable = canJumpToStep(item.num, item.stage);
            return (
              <button
                key={item.num}
                type="button"
                onClick={() => handleStepClick(item.num, item.stage)}
                disabled={!isClickable && !isActive}
                title={
                  isActive
                    ? `Current: Step ${item.num} (${item.label})`
                    : isClickable
                      ? `Go to Step ${item.num}: ${item.label}`
                      : `Complete earlier steps to unlock Step ${item.num}`
                }
                aria-current={isActive ? "step" : undefined}
                className={`relative z-10 flex flex-col items-center gap-1.5 group focus:outline-none ${
                  isClickable ? "cursor-pointer" : isActive ? "cursor-default" : "cursor-not-allowed"
                }`}
              >
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs transition-all ${
                    isActive
                      ? "bg-[#f97316] text-white ring-4 ring-[#f97316]/20 shadow-sm"
                      : isComplete
                        ? "bg-[#556b2f] text-white group-hover:bg-[#465a26] group-hover:ring-4 group-hover:ring-[#556b2f]/20 group-hover:scale-105"
                        : isClickable
                          ? "bg-white text-[#1e293b] border-2 border-[#a8ae8a] group-hover:border-[#f97316] group-hover:text-[#ea580c] group-hover:scale-105"
                          : "bg-[#f1f5f9] text-[#94a3b8] border border-[#e5e7eb]"
                  }`}
                >
                  {item.num}
                </div>
                <span
                  className={`text-[11px] font-semibold transition-colors ${
                    isActive
                      ? "text-[#ea580c]"
                      : isComplete
                        ? "text-[#556b2f] group-hover:text-[#1e293b]"
                        : isClickable
                          ? "text-[#1e293b] group-hover:text-[#ea580c]"
                          : "text-[#94a3b8]"
                  }`}
                >
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Inline Error Banner */}
      {errorMessage && (
        <div className="max-w-5xl mx-auto mb-6 p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 flex items-start justify-between gap-4">
          <div className="flex items-start gap-2 text-sm">
            <AlertTriangle size={18} className="text-red-600 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
          <button
            onClick={() => setErrorMessage(null)}
            className="text-red-700 hover:text-red-900 text-xs font-semibold shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* STEP 1: SELECT PRODUCT & LANGUAGE */}
      {stage === 1 && (
        <div className="glass-card p-6 sm:p-8 max-w-5xl mx-auto space-y-8">
          <div className="space-y-4">
            <div>
              <h2 className="text-2xl font-bold text-[#1e293b] flex items-center gap-2">
                <Layers className="text-[#556b2f]" /> 1. Select Product &amp; Video Language
              </h2>
              <p className="text-sm text-[#64748b] mt-1">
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
                        setMaxStageReached(3);
                      }
                    }}
                    className={`p-6 rounded-xl border text-left transition-all ${
                      isSelected
                        ? "bg-[#fff7ed] border-[#f97316] ring-1 ring-[#f97316]/30 shadow-sm"
                        : "bg-[#f8fafc] border-[#e5e7eb] hover:border-[#a8ae8a] hover:bg-white"
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xl font-bold text-[#1e293b]">{product.name}</span>
                      {isSelected && <CheckCircle2 size={20} className="text-[#f97316]" />}
                    </div>
                    <p className="text-xs text-[#64748b]">{product.tagline}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-3 pt-6 border-t border-[#e5e7eb]">
            <h3 className="text-lg font-bold text-[#1e293b]">Video Language</h3>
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
                        setMaxStageReached(3);
                      }
                    }}
                    className={`p-4 rounded-xl border text-left transition-all ${
                      isSelected
                        ? "bg-[#fff7ed] border-[#f97316] ring-1 ring-[#f97316]/30 shadow-sm"
                        : "bg-[#f8fafc] border-[#e5e7eb] hover:border-[#a8ae8a] hover:bg-white"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <span className="text-sm font-bold text-[#1e293b]">{lang.shortLabel}</span>
                      {isSelected && <CheckCircle2 size={15} className="text-[#f97316] shrink-0" />}
                    </div>
                    <p className="text-[11px] text-[#64748b]">{lang.description}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {renderFooter(
            <button
              onClick={() => goToStage(2)}
              className="px-7 py-2.5 bg-[#f97316] hover:bg-[#ea580c] text-white rounded-lg font-bold text-sm flex items-center gap-2 transition-all shadow-sm"
            >
              Next: Select Avatar <ArrowRight size={17} />
            </button>
          )}
        </div>
      )}

      {/* STEP 2: SELECT AVATAR (3 / 4 / 5 / 6) */}
      {stage === 2 && (
        <div className="glass-card p-6 sm:p-8 max-w-5xl mx-auto space-y-6">
          <div>
            <h2 className="text-2xl font-bold text-[#1e293b] flex items-center gap-2">
              <Cpu className="text-[#556b2f]" /> 2. Select Avatar Engine
            </h2>
            <p className="text-sm text-[#64748b] mt-1">
              Maps directly to HeyGen rendering engine (3 / 4 / 5 / 6) used during final video generation.
            </p>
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
                      ? "bg-[#fff7ed] border-[#f97316] ring-1 ring-[#f97316]/30 shadow-sm"
                      : "bg-[#f8fafc] border-[#e5e7eb] hover:border-[#a8ae8a] hover:bg-white"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className={`text-2xl font-extrabold ${isSelected ? "text-[#ea580c]" : "text-[#1e293b]"}`}>
                      {engine.version}
                    </span>
                    <span className="text-xs px-2 py-0.5 rounded bg-[#f2f4ec] border border-[#a8ae8a]/60 text-[#556b2f] font-semibold">
                      {engine.rateLabel}
                    </span>
                  </div>
                  <div className="text-sm font-bold text-[#1e293b]">{engine.label}</div>
                  <div className="text-[11px] font-mono text-[#64748b]">{engine.engineType}</div>
                  <p className="text-xs text-[#64748b] mt-1">{engine.description}</p>
                </button>
              );
            })}
          </div>

          {renderFooter(
            <button
              onClick={enterTopicStage}
              className="px-7 py-2.5 bg-[#f97316] hover:bg-[#ea580c] text-white rounded-lg font-bold text-sm flex items-center gap-2 transition-all shadow-sm"
            >
              Next: Topic &amp; Duration <ArrowRight size={17} />
            </button>
          )}
        </div>
      )}

      {/* STEPS 3, 4 & 5: TOPIC + DURATION SIDE-BY-SIDE -> GENERATE SCRIPT */}
      {stage === 3 && (
        <div className="glass-card p-6 sm:p-8 max-w-5xl mx-auto space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Left: Topic Selection (Step 3) */}
            <div className="lg:col-span-2 space-y-5">
              <div className="flex flex-wrap justify-between items-start gap-3">
                <div>
                  <h2 className="text-2xl font-bold text-[#1e293b] flex items-center gap-2">
                    <Sparkles className="text-[#556b2f]" /> 3. Select or Enter Topic
                  </h2>
                  <p className="text-xs text-[#64748b] mt-1">
                    Showing topics tailored for <strong className="text-[#556b2f]">{activeProduct?.name}</strong>
                    {activeProduct?.tagline ? ` — ${activeProduct.tagline}` : ""}.
                  </p>
                </div>
                {topicMode === "suggested" && (
                  <button
                    type="button"
                    onClick={() => handleGenerateTopics()}
                    disabled={isGeneratingTopics}
                    className="flex items-center gap-2 text-xs px-3.5 py-2 bg-[#f2f4ec] text-[#556b2f] hover:bg-[#e7ecd9] rounded-lg transition-colors disabled:opacity-50 border border-[#a8ae8a] font-semibold"
                  >
                    {isGeneratingTopics ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                    Refresh {activeProduct?.name} Topics
                  </button>
                )}
              </div>

              {/* Explicit Suggested vs Custom Topic Toggle */}
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#f1f5f9] border border-[#e5e7eb] rounded-xl">
                <button
                  type="button"
                  onClick={() => setTopicMode("suggested")}
                  className={`py-2.5 px-4 rounded-lg text-sm font-semibold transition-all flex items-center justify-center gap-2 ${
                    topicMode === "suggested"
                      ? "bg-[#1e293b] text-white shadow-sm"
                      : "text-[#64748b] hover:text-[#1e293b]"
                  }`}
                >
                  <Sparkles size={15} /> Suggested Topics
                </button>
                <button
                  type="button"
                  onClick={() => setTopicMode("custom")}
                  className={`py-2.5 px-4 rounded-lg text-sm font-semibold transition-all flex items-center justify-center gap-2 ${
                    topicMode === "custom"
                      ? "bg-[#1e293b] text-white shadow-sm"
                      : "text-[#64748b] hover:text-[#1e293b]"
                  }`}
                >
                  <Edit3 size={15} /> Custom Topic
                </button>
              </div>

              {topicMode === "custom" ? (
                <div className="space-y-4 bg-[#f8fafc] border border-[#e5e7eb] rounded-xl p-5">
                  <div>
                    <label className="block text-sm font-semibold text-[#1e293b] mb-2">
                      Enter your custom {activeProduct?.name} topic
                    </label>
                    <textarea
                      value={topic}
                      onChange={(e) => setTopic(e.target.value)}
                      placeholder={`e.g., How ${activeProduct?.name} helps teams avoid delays and cost overruns`}
                      rows={3}
                      className="w-full px-4 py-3 bg-white border border-[#cbd5e1] rounded-lg focus:border-[#f97316] focus:ring-2 focus:ring-[#f97316]/20 text-[#1e293b] placeholder-[#94a3b8] outline-none text-base resize-none"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs text-[#64748b]">
                      {topic.trim()
                        ? `Ready to generate a ${targetDuration}s script (${wordRange.min}–${wordRange.max} words).`
                        : "Type a topic above, then click Generate Script below."}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setTopicMode("suggested");
                        void handleGenerateTopics(topic);
                      }}
                      disabled={!topic.trim() || isGeneratingTopics}
                      className="text-xs px-3 py-2 bg-[#f2f4ec] hover:bg-[#e7ecd9] text-[#556b2f] border border-[#a8ae8a] rounded-lg font-semibold disabled:opacity-40"
                    >
                      Get 3 AI Angles for This Topic
                    </button>
                  </div>
                </div>
              ) : suggestedTopics.length > 0 ? (
                <div className="grid grid-cols-1 gap-3.5">
                  {suggestedTopics.map((item, idx) => {
                    const isSelected = topic === item.topic;
                    return (
                      <div
                        key={idx}
                        className={`flex flex-col gap-3 p-5 rounded-xl border transition-all cursor-pointer ${
                          isSelected
                            ? "bg-[#fff7ed] border-[#f97316] ring-1 ring-[#f97316]/30 shadow-sm"
                            : "bg-[#f8fafc] border-[#e5e7eb] hover:border-[#a8ae8a] hover:bg-white"
                        }`}
                        onClick={() => setTopic(item.topic)}
                      >
                        <div className="flex justify-between items-start gap-4">
                          <div className="flex-1 space-y-2">
                            <h3 className="text-[#1e293b] font-bold text-base leading-snug">{item.topic}</h3>
                            {item.primaryTemplate && (
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-xs bg-[#f2f4ec] text-[#556b2f] px-2 py-1 rounded-md border border-[#a8ae8a]/70 flex items-center gap-1 font-medium">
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
                                  className="text-xs text-[#ea580c] hover:text-[#c2410c] font-semibold underline"
                                >
                                  View sample
                                </button>
                              </div>
                            )}
                          </div>
                          {item.reasoning && (
                            <div className="group relative" onClick={(e) => e.stopPropagation()}>
                              <Info size={18} className="text-[#64748b] hover:text-[#f97316] cursor-help" />
                              <div className="absolute right-0 top-6 w-72 p-4 bg-white border border-[#cbd5e1] rounded-xl shadow-xl opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all z-20 text-xs space-y-2">
                                <div>
                                  <strong className="text-[#556b2f] block mb-1">Why perfect?</strong>
                                  {Array.isArray(item.reasoning.perfectForYou) ? (
                                    <ul className="list-disc pl-4 text-[#1e293b] space-y-1">
                                      {item.reasoning.perfectForYou.map((pt, i) => (
                                        <li key={i}>{pt}</li>
                                      ))}
                                    </ul>
                                  ) : (
                                    <p className="text-[#1e293b]">{item.reasoning.perfectForYou}</p>
                                  )}
                                </div>
                                <div>
                                  <strong className="text-[#ea580c] block mb-1">Why audience wants this?</strong>
                                  <p className="text-[#1e293b]">{item.reasoning.audienceWantsThis}</p>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>

                        {isSelected && (
                          <div className="pt-3 border-t border-[#fed7aa] space-y-3" onClick={(e) => e.stopPropagation()}>
                            <p className="text-xs text-[#1e293b] italic">
                              <span className="text-[#64748b] not-italic font-medium">Reason:</span>{" "}
                              {item.templateReasoning || "N/A"}
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {!confirmedTopics[item.topic] ? (
                                <>
                                  <button
                                    onClick={() =>
                                      setConfirmedTopics((prev) => ({ ...prev, [item.topic]: true }))
                                    }
                                    className="px-3 py-1.5 bg-[#556b2f] hover:bg-[#465a26] text-white rounded-md text-xs font-semibold"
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
                                    className="px-3 py-1.5 bg-white hover:bg-[#f1f5f9] text-[#1e293b] border border-[#cbd5e1] rounded-md text-xs font-semibold"
                                  >
                                    Change Template
                                  </button>
                                </>
                              ) : (
                                <span className="px-3 py-1 bg-[#f2f4ec] text-[#556b2f] border border-[#a8ae8a] rounded-md text-xs font-semibold flex items-center gap-1.5">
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
                                  className="flex-1 bg-white border border-[#cbd5e1] text-xs rounded-md p-2 text-[#1e293b] outline-none focus:border-[#f97316]"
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
                                  className="px-3 py-1.5 bg-[#556b2f] hover:bg-[#465a26] text-white rounded-md text-xs font-semibold"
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
                <div className="py-10 text-center text-[#64748b] text-sm bg-[#f8fafc] border border-dashed border-[#cbd5e1] rounded-xl">
                  {isGeneratingTopics
                    ? "Generating topic suggestions..."
                    : "No suggestions loaded yet. Enter a custom topic above or click Refresh Topics."}
                </div>
              )}
            </div>

            {/* Right: Duration Selector (Step 4) */}
            <div
              id="duration-panel"
              className="bg-[#f8fafc] border border-[#e5e7eb] rounded-xl p-5 space-y-5 h-fit"
            >
              <div>
                <h2 className="text-xl font-bold text-[#1e293b] flex items-center gap-2">
                  <Clock className="text-[#556b2f]" /> 4. Video Duration
                </h2>
                <p className="text-xs text-[#64748b] mt-1">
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
                          ? "bg-[#fff7ed] border-[#f97316] ring-1 ring-[#f97316]/30 shadow-sm"
                          : "bg-white border-[#e5e7eb] hover:border-[#a8ae8a]"
                      }`}
                    >
                      <div className={`text-lg font-extrabold ${isSelected ? "text-[#ea580c]" : "text-[#1e293b]"}`}>
                        {sec}s
                      </div>
                      <div className="text-[11px] text-[#64748b]">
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
                      ? "bg-[#fff7ed] border-[#f97316] text-[#ea580c]"
                      : "bg-white border-[#cbd5e1] text-[#1e293b] hover:border-[#a8ae8a]"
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
                      className="flex-1 bg-white border border-[#cbd5e1] rounded-lg px-3 py-2 text-[#1e293b] text-sm outline-none focus:border-[#f97316] focus:ring-2 focus:ring-[#f97316]/20"
                    />
                    <span className="text-xs text-[#64748b]">seconds</span>
                  </div>
                )}
              </div>

              {/* Guideline Summary */}
              <div className="bg-white border border-[#e5e7eb] rounded-xl p-4 space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="text-[#64748b]">Language</span>
                  <span className="text-[#1e293b] font-bold">{activeLanguage.label}</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-[#64748b]">Selected duration</span>
                  <span className="text-[#1e293b] font-bold">{targetDuration} seconds</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-[#64748b]">Target narration</span>
                  <span className="text-[#556b2f] font-bold">
                    {wordRange.min}–{wordRange.max} words
                  </span>
                </div>
                <p className="text-[11px] text-[#64748b] pt-2 border-t border-[#e5e7eb]">
                  Actual duration is measured after voice generation and flagged if it drifts materially (&gt;±15% or ±5s).
                </p>
              </div>
            </div>
          </div>

          {renderFooter(
            <button
              id="generate-script-btn"
              onClick={handleGenerateScript}
              disabled={isGeneratingScript || !topic.trim()}
              className="px-7 py-2.5 bg-[#f97316] hover:bg-[#ea580c] text-white rounded-lg font-bold text-sm flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed transition-all shadow-sm"
            >
              {isGeneratingScript ? (
                <>
                  <Loader2 className="animate-spin" size={16} />
                  Generating {targetDuration}s Script...
                </>
              ) : (
                <>
                  5. Generate {targetDuration}s Script <ArrowRight size={17} />
                </>
              )}
            </button>
          )}
        </div>
      )}

      {/* STEP 6: EDIT & APPROVE SCRIPT */}
      {stage === 4 && finalScript && (
        <div className="glass-card p-6 sm:p-8 max-w-5xl mx-auto space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e5e7eb] pb-4">
            <div className="flex items-center gap-2.5">
              <Edit3 className="text-[#556b2f]" />
              <div>
                <h2 className="text-2xl font-bold text-[#1e293b]">6. Edit &amp; Approve Script</h2>
                <p className="text-xs text-[#64748b] mt-0.5">
                  Approve the script for a <strong className="text-[#1e293b]">{targetDuration}s</strong> target before generating voice narration.
                </p>
              </div>
            </div>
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

          {renderFooter(
            <button
              onClick={() => {
                setScriptApproved(true);
                goToStage(5);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              className="px-7 py-2.5 bg-[#f97316] hover:bg-[#ea580c] text-white rounded-lg font-bold text-sm flex items-center gap-2 transition-all shadow-sm"
            >
              <CheckCircle2 size={17} />
              Approve Script &amp; Generate Voice
            </button>
          )}
        </div>
      )}

      {/* STEP 7: VOICE NARRATION & ACTUAL DURATION CHECK */}
      {stage === 5 && (
        <div className="glass-card p-6 sm:p-8 max-w-5xl mx-auto space-y-6">
          <div className="border-b border-[#e5e7eb] pb-4">
            <h2 className="text-2xl font-bold text-[#1e293b] flex items-center gap-2">
              <Mic className="text-[#556b2f]" /> 7. Generate Voice Narration
            </h2>
            <p className="text-xs text-[#64748b] mt-1">
              Script approved: <strong className="text-[#1e293b]">{scriptApproved ? "Yes" : "Review"}</strong> · Target duration:{" "}
              <strong className="text-[#1e293b]">{targetDuration}s</strong> ({wordRange.min}–{wordRange.max} words)
            </p>
          </div>

          <button
            onClick={handleGenerateAudio}
            disabled={isGeneratingAudio}
            className="w-full py-4 bg-[#556b2f] hover:bg-[#465a26] text-white rounded-xl font-bold text-base flex justify-center items-center gap-2.5 transition-all shadow-sm disabled:opacity-50"
          >
            {isGeneratingAudio ? <Loader2 className="animate-spin" size={20} /> : <Mic size={20} />}
            {isGeneratingAudio
              ? "Generating Voice & Measuring Duration..."
              : audioUrl
                ? "Regenerate Voice Narration"
                : "Generate Voice Narration"}
          </button>

          {audioUrl && (
            <div className="space-y-5">
              <div className="bg-[#f2f4ec] p-5 rounded-xl border border-[#a8ae8a]/70">
                <h3 className="text-[#1e293b] font-semibold mb-3 text-sm">Narration Playback</h3>
                <audio controls className="w-full" src={audioUrl}>
                  Your browser does not support the audio element.
                </audio>
              </div>

              {/* Actual vs Target Duration Check */}
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="bg-[#f8fafc] border border-[#e5e7eb] rounded-xl p-4">
                  <div className="text-xs text-[#64748b]">Selected Target</div>
                  <div className="text-2xl font-extrabold text-[#1e293b] mt-1">{targetDuration}s</div>
                </div>
                <div className="bg-[#f8fafc] border border-[#e5e7eb] rounded-xl p-4">
                  <div className="text-xs text-[#64748b]">Actual Audio</div>
                  <div className="text-2xl font-extrabold text-[#556b2f] mt-1">
                    {actualAudioDuration !== null ? `${actualAudioDuration}s` : "—"}
                  </div>
                </div>
                <div className="bg-[#f8fafc] border border-[#e5e7eb] rounded-xl p-4">
                  <div className="text-xs text-[#64748b]">Variance</div>
                  <div
                    className={`text-2xl font-extrabold mt-1 ${
                      durationVariance?.isMaterial ? "text-[#ea580c]" : "text-green-600"
                    }`}
                  >
                    {durationVariance
                      ? `${durationVariance.diffSeconds > 0 ? "+" : ""}${durationVariance.diffSeconds}s`
                      : "—"}
                  </div>
                </div>
              </div>

              {durationVariance?.isMaterial ? (
                <div className="p-5 rounded-xl bg-[#fff7ed] border border-[#fdba74] space-y-4">
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="text-[#ea580c] shrink-0 mt-0.5" size={20} />
                    <div className="text-sm text-[#1e293b]">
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
                      className="px-4 py-2 bg-[#f97316] hover:bg-[#ea580c] text-white font-bold rounded-lg text-sm"
                    >
                      Adjust Script to Match {targetDuration}s
                    </button>
                    {!durationMismatchApproved ? (
                      <button
                        onClick={() => setDurationMismatchApproved(true)}
                        className="px-4 py-2 bg-white hover:bg-[#f1f5f9] text-[#1e293b] border border-[#cbd5e1] font-semibold rounded-lg text-sm"
                      >
                        Approve &amp; Proceed with {actualAudioDuration}s
                      </button>
                    ) : (
                      <span className="px-4 py-2 bg-green-50 text-green-700 border border-green-200 rounded-lg text-sm font-semibold flex items-center gap-2">
                        <CheckCircle2 size={16} /> Variance Approved
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-green-50 border border-green-200 text-green-800 text-sm flex items-center gap-2">
                  <CheckCircle2 size={18} className="text-green-600" /> Narration duration closely matches your selected {targetDuration}s target.
                </div>
              )}
            </div>
          )}

          {renderFooter(
            <button
              onClick={() => {
                goToStage(6);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              disabled={!canProceedFromVoice}
              className="px-7 py-2.5 bg-[#f97316] hover:bg-[#ea580c] text-white rounded-lg font-bold text-sm flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed transition-all shadow-sm"
            >
              8. Configure B-Roll Settings <ArrowRight size={17} />
            </button>
          )}
        </div>
      )}

      {/* STEP 8: CONFIGURE B-ROLL SETTINGS (NO DURATION SELECTOR HERE!) */}
      {stage === 6 && (
        <div className="glass-card p-6 sm:p-8 max-w-5xl mx-auto space-y-6">
          <div className="border-b border-[#e5e7eb] pb-4">
            <h2 className="text-2xl font-bold text-[#1e293b] flex items-center gap-2">
              <Settings className="text-[#556b2f]" /> 8. Configure B-Roll Settings
            </h2>
            <p className="text-xs text-[#64748b] mt-1">
              Duration is locked from Step 4. B-roll timing uses actual narration length ({effectiveBrollDuration}s, CTA cutoff at {brollBounds.lastClipLatestEnd}s).
            </p>
          </div>

          {/* Read-only locked timing badge */}
          <div className="bg-[#f2f4ec] border border-[#a8ae8a]/70 rounded-xl p-4 flex flex-wrap gap-6 text-sm">
            <div>
              <span className="text-[#64748b]">Target duration (locked):</span>{" "}
              <strong className="text-[#1e293b]">{targetDuration}s</strong>
            </div>
            <div>
              <span className="text-[#64748b]">Actual narration:</span>{" "}
              <strong className="text-[#556b2f]">{effectiveBrollDuration}s</strong>
            </div>
            <div>
              <span className="text-[#64748b]">B-roll active window:</span>{" "}
              <strong className="text-[#ea580c]">0s – {brollBounds.lastClipLatestEnd}s</strong>
            </div>
          </div>

          <div className="space-y-6">
            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
                <h3 className="text-base font-bold text-[#1e293b]">Avatar Look Preset</h3>
                <span className="text-xs font-medium text-[#556b2f]">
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
                        ? "bg-[#fff7ed] border-[#f97316] ring-1 ring-[#f97316]/30 shadow-sm"
                        : "bg-[#f8fafc] border-[#e5e7eb] hover:border-[#a8ae8a] hover:bg-white"
                    }`}
                  >
                    <div
                      className={`w-16 h-16 mx-auto rounded-full mb-2 overflow-hidden border-2 ${
                        selectedAvatarLook === look ? "border-[#f97316]" : "border-[#a8ae8a]"
                      }`}
                    >
                      <img
                        src={`/avatars/${selectedProduct}/${look.toLowerCase()}.png`}
                        alt={`${activeProduct?.name ?? selectedProduct} ${look}`}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <span className="font-semibold text-[#1e293b] text-sm">{look}</span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <h3 className="text-base font-bold text-[#1e293b] mb-3">B-Roll Density</h3>
              <div className="flex gap-3">
                {BROLL_OPTIONS.map((freq) => (
                  <button
                    key={freq}
                    type="button"
                    onClick={() => setBrollFrequency(freq)}
                    className={`flex-1 py-3 rounded-lg border transition-all font-semibold text-sm ${
                      brollFrequency === freq
                        ? "bg-[#1e293b] text-white border-[#1e293b] shadow-sm"
                        : "bg-[#f8fafc] text-[#64748b] border-[#e5e7eb] hover:border-[#a8ae8a] hover:text-[#1e293b]"
                    }`}
                  >
                    {freq}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <h3 className="text-base font-bold text-[#1e293b] mb-3">Creative Director / Editor Notes</h3>
              <textarea
                value={editorInstructions}
                onChange={(e) => setEditorInstructions(e.target.value)}
                placeholder="e.g., Emphasize close-ups on product actions, keep pacing snappy, hold final CTA on avatar only..."
                className="w-full bg-white border border-[#cbd5e1] text-sm rounded-lg p-4 text-[#1e293b] placeholder-[#94a3b8] outline-none focus:border-[#f97316] focus:ring-2 focus:ring-[#f97316]/20 h-28 resize-none"
              />
            </div>
          </div>

          {renderFooter(
            <button
              onClick={handleGenerateBrollPlan}
              disabled={isGeneratingBrollPlan}
              className="px-7 py-2.5 bg-[#f97316] hover:bg-[#ea580c] text-white rounded-lg font-bold text-sm flex items-center gap-2 transition-all shadow-sm disabled:opacity-50"
            >
              {isGeneratingBrollPlan ? (
                <Loader2 className="animate-spin" size={16} />
              ) : (
                <Sparkles size={16} />
              )}
              {isGeneratingBrollPlan ? "Planning B-Roll Timeline..." : "9. Generate B-Roll Plan"}
            </button>
          )}
        </div>
      )}

      {/* STEP 9: B-ROLL PLAN */}
      {stage === 7 && (
        <div className="glass-card p-6 sm:p-8 max-w-5xl mx-auto space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e5e7eb] pb-4">
            <div>
              <h2 className="text-2xl font-bold text-[#1e293b] flex items-center gap-2">
                <Video className="text-[#556b2f]" /> 9. B-Roll Plan Ready
              </h2>
              <p className="text-xs text-[#64748b] mt-1">
                Mapped to actual voice duration ({effectiveBrollDuration}s) · Target: {targetDuration}s · CTA cutoff:{" "}
                {ctaCutoffSecond ?? brollBounds.lastClipLatestEnd}s · Density: {brollFrequency}
              </p>
            </div>
            <button
              onClick={handleGenerateBrollPlan}
              disabled={isGeneratingBrollPlan}
              className="text-sm px-4 py-2 bg-[#f2f4ec] hover:bg-[#e7ecd9] border border-[#a8ae8a] rounded-lg text-[#556b2f] font-semibold disabled:opacity-50"
            >
              {isGeneratingBrollPlan ? "Regenerating..." : "Regenerate Plan"}
            </button>
          </div>

          <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
            {(brollPlan || []).map((clip, i) => (
              <div key={i} className="bg-[#f8fafc] p-4 rounded-xl border border-[#e5e7eb] space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm text-[#556b2f] font-bold">
                    Clip {i + 1}: {clip.start_second ?? clip.start}s – {clip.end_second ?? clip.end}s (
                    {clip.duration_seconds}s)
                  </span>
                  <span className="text-[11px] uppercase px-2 py-0.5 rounded bg-white border border-[#cbd5e1] text-[#1e293b] font-semibold">
                    {clip.media_type || "video"}
                  </span>
                </div>
                {clip.scene && <p className="text-xs font-medium text-[#1e293b]">{clip.scene}</p>}
                <p className="text-xs text-[#64748b] bg-white p-2.5 rounded border border-[#e5e7eb]">
                  {clip.veo_prompt || clip.prompt}
                </p>
              </div>
            ))}
            {(!brollPlan || brollPlan.length === 0) && (
              <div className="p-8 text-center text-[#64748b] text-sm bg-[#f8fafc] border border-dashed border-[#cbd5e1] rounded-xl">
                No B-roll clips returned. Try regenerating or switching B-roll density.
              </div>
            )}
          </div>

          {renderFooter(
            <button
              onClick={() => {
                goToStage(8);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              className="px-7 py-2.5 bg-[#f97316] hover:bg-[#ea580c] text-white rounded-lg font-bold text-sm flex items-center gap-2 transition-all shadow-sm"
            >
              10. Generate Final Video <ArrowRight size={17} />
            </button>
          )}
        </div>
      )}

      {/* STEP 10: GENERATE FINAL VIDEO */}
      {stage === 8 && (
        <div className="glass-card p-6 sm:p-8 max-w-5xl mx-auto space-y-6">
          <div className="border-b border-[#e5e7eb] pb-4">
            <h2 className="text-2xl font-bold text-[#1e293b] flex items-center gap-2">
              <Sparkles className="text-[#f97316]" /> 10. Generate Final Video
            </h2>
            <p className="text-xs text-[#64748b] mt-1">
              Engine: <strong className="text-[#556b2f]">{activeAvatarEngine.label}</strong> ({activeAvatarEngine.engineType}) · Look:{" "}
              <strong className="text-[#1e293b]">{selectedAvatarLook}</strong> · Target:{" "}
              <strong className="text-[#1e293b]">{targetDuration}s</strong> · Narration:{" "}
              <strong className="text-[#556b2f]">{effectiveBrollDuration}s</strong>
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Avatar Render */}
            <div className="bg-[#f8fafc] border border-[#e5e7eb] rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold text-[#1e293b]">Avatar Video</h3>
                <span className="text-xs font-semibold text-[#556b2f] bg-[#f2f4ec] px-2 py-0.5 rounded border border-[#a8ae8a]/60">
                  {activeAvatarEngine.rateLabel}
                </span>
              </div>
              {avatarVideoUrl ? (
                <video src={avatarVideoUrl} controls className="w-full rounded-lg border border-[#cbd5e1]" />
              ) : (
                <div className="p-8 bg-white rounded-lg border border-dashed border-[#cbd5e1] text-center text-xs text-[#64748b]">
                  Render the HeyGen avatar video first, then assemble B-roll clips on top.
                </div>
              )}
              <button
                onClick={handleGenerateAvatarVideo}
                disabled={isGeneratingAvatar || !audioUrl}
                className="w-full py-3 bg-[#f97316] hover:bg-[#ea580c] text-white rounded-lg font-bold flex justify-center items-center gap-2 disabled:opacity-50 shadow-sm"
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
            <div className="bg-[#f8fafc] border border-[#e5e7eb] rounded-xl p-5 space-y-4">
              <h3 className="text-lg font-bold text-[#1e293b]">Final Stitched Reel</h3>
              {finalAssembledVideoUrl ? (
                <>
                  <video
                    src={finalAssembledVideoUrl}
                    controls
                    className="w-full rounded-lg border border-[#cbd5e1]"
                  />
                  {assemblySummary && (
                    <p className="text-xs font-semibold text-[#556b2f]">
                      Applied {assemblySummary.usedBrollCount ?? 0} of {assemblySummary.totalBrollCount ?? 0} planned B-roll clips.
                    </p>
                  )}
                </>
              ) : (
                <div className="p-8 bg-white rounded-lg border border-dashed border-[#cbd5e1] text-center text-xs text-[#64748b]">
                  Once the avatar video is ready, click assemble to generate and stitch all {brollPlan?.length || 0} B-roll clips.
                </div>
              )}
              <button
                onClick={handleAssembleFinalVideo}
                disabled={isAssembling || !avatarVideoUrl}
                className="w-full py-3 bg-[#556b2f] hover:bg-[#465a26] text-white rounded-lg font-bold flex justify-center items-center gap-2 disabled:opacity-50 shadow-sm"
              >
                {isAssembling ? <Loader2 className="animate-spin" size={18} /> : <Sparkles size={18} />}
                {isAssembling ? "Generating B-Roll & Stitching..." : "Assemble Final Video"}
              </button>
            </div>
          </div>

          {renderFooter(
            <button
              onClick={handleResetProject}
              className="px-7 py-2.5 bg-[#1e293b] text-white hover:bg-[#0f172a] rounded-lg font-bold text-sm transition-colors shadow-sm"
            >
              Start New Reel Project
            </button>
          )}
        </div>
      )}

      {/* Template Preview Modal */}
      {previewTemplateModal && TEMPLATE_PREVIEWS[previewTemplateModal] && (
        <div
          className="fixed inset-0 bg-[#0f172a]/60 backdrop-blur-xs flex items-center justify-center z-50 p-4"
          onClick={() => setPreviewTemplateModal(null)}
        >
          <div
            className="bg-white border border-[#e5e7eb] rounded-2xl p-6 max-w-md w-full shadow-2xl relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setPreviewTemplateModal(null)}
              className="absolute top-4 right-4 text-[#64748b] hover:text-[#1e293b] bg-[#f1f5f9] hover:bg-[#e2e8f0] rounded-full w-8 h-8 flex items-center justify-center"
            >
              ✕
            </button>
            <h3 className="text-xl font-bold text-[#1e293b] mb-2">{previewTemplateModal} Example</h3>
            <p className="text-sm text-[#64748b] mb-4">{TEMPLATE_PREVIEWS[previewTemplateModal].desc}</p>
            <div className="aspect-[9/16] bg-[#0f172a] rounded-lg overflow-hidden border border-[#e5e7eb]">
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
