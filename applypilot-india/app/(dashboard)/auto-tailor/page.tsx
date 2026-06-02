"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { DomainSelector } from "@/components/DomainSelector";
import { type Domain } from "@/lib/utils/domains";

export default function AutoTailorPage() {
  const router = useRouter();
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDomainSelect = async (domain: Domain) => {
    setIsProcessing(true);
    setError(null);

    try {
      const response = await fetch("/api/auto-tailor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domainId: domain.id }),
      });

      const data = await response.json();

      if (!response.ok) {
        setError(data.error || "Failed to generate tailored resume");
        setIsProcessing(false);
        return;
      }

      if (data.versionId) {
        router.push(`/resume-builder/${data.versionId}`);
      }
    } catch (err) {
      setError("Network error. Please try again.");
      setIsProcessing(false);
    }
  };

  return (
    <div className="container py-8">
      <div className="max-w-4xl mx-auto">
        <div className="mb-8">
          <h1 className="text-3xl font-bold mb-2">Auto-Tailor Your Resume</h1>
          <p className="text-muted-foreground">
            Select a domain and we'll automatically generate a tailored resume
            based on your primary resume
          </p>
        </div>

        {error && (
          <div className="mb-6 p-4 bg-destructive/10 border border-destructive/20 rounded-lg">
            <p className="text-destructive font-medium">{error}</p>
          </div>
        )}

        {/* ── ADD THIS BLOCK ──────────────────────────── */}
        {isProcessing && (
          <div className="mb-6 p-6 bg-blue-50 border border-blue-200 rounded-lg text-center">
            {/* Spinner */}
            <div className="flex justify-center mb-4">
              <div className="w-10 h-10 border-4 border-blue-500 border-t-transparent rounded-full animate-spin" />
            </div>
            <p className="text-blue-700 font-semibold text-lg">
              Tailoring your resume with AI...
            </p>
            <p className="text-blue-500 text-sm mt-1">
              ⏳ This takes 2–5 minutes. Please don't close this tab.
            </p>
            <div className="mt-4 text-xs text-blue-400 space-y-1">
              <p>✅ Analyzing job description</p>
              <p>✅ Matching your skills</p>
              <p>🔄 Generating tailored resume...</p>
            </div>
          </div>
        )}
        {/* ─────────────────────────────────────────────── */}

        <DomainSelector
          onDomainSelect={handleDomainSelect}
          isProcessing={isProcessing}
        />
      </div>
    </div>
  );
}