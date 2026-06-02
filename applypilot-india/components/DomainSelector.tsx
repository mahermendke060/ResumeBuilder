"use client";

import { useState } from "react";
import { Sparkles, Loader2 } from "lucide-react";
import { TOP_5_DOMAINS, type Domain } from "@/lib/utils/domains";

interface DomainSelectorProps {
  onDomainSelect: (domain: Domain) => void;
  isProcessing?: boolean;
}

export function DomainSelector({ onDomainSelect, isProcessing = false }: DomainSelectorProps) {
  const [selectedDomain, setSelectedDomain] = useState<string | null>(null);

  const handleSelect = (domain: Domain) => {
    setSelectedDomain(domain.id);
    onDomainSelect(domain);
  };

  return (
    <div className="w-full max-w-4xl mx-auto">
      <div className="text-center mb-8">
        <h2 className="text-2xl font-semibold mb-2">Select Your Target Domain</h2>
        <p className="text-muted-foreground">
          Choose a domain to automatically generate a tailored resume based on your uploaded resume
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {TOP_5_DOMAINS.map((domain) => (
          <button
            key={domain.id}
            onClick={() => !isProcessing && handleSelect(domain)}
            disabled={isProcessing}
            className={`
              relative p-6 rounded-xl border-2 transition-all duration-200
              ${selectedDomain === domain.id
                ? "border-primary bg-primary/5 ring-2 ring-primary/20"
                : "border-border hover:border-primary/50 hover:bg-secondary/50"
              }
              ${isProcessing ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}
            `}
          >
            <div className="text-4xl mb-3">{domain.icon}</div>
            <h3 className="font-semibold text-lg mb-1">{domain.name}</h3>
            <p className="text-sm text-muted-foreground">
              AI-powered tailoring for {domain.name.toLowerCase()} roles
            </p>
            
            {selectedDomain === domain.id && isProcessing && (
              <div className="absolute inset-0 flex items-center justify-center bg-background/80 rounded-xl">
                <div className="flex flex-col items-center gap-2">
                  <Loader2 className="h-6 w-6 animate-spin text-primary" />
                  <span className="text-sm font-medium">Processing...</span>
                </div>
              </div>
            )}
          </button>
        ))}
      </div>

      {isProcessing && (
        <div className="mt-8 p-4 bg-secondary/50 rounded-lg border">
          <div className="flex items-center gap-3">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
            <div className="flex-1">
              <p className="font-medium">Generating your tailored resume</p>
              <p className="text-sm text-muted-foreground">
                This may take 2-4 minutes. We're analyzing your resume and the job description...
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
