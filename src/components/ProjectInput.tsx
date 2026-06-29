import React, { useState } from 'react';
import { Sparkles, Calendar, Clock, ChevronRight, BookOpen, Laptop, Target, GraduationCap } from 'lucide-react';
import { motion } from 'motion/react';

interface ProjectInputProps {
  onSubmit: (data: {
    project_name: string;
    deadline: string;
    daily_hours_allocated: number;
    additional_context: string;
  }) => void;
  isLoading: boolean;
}

const TEMPLATES = [
  {
    title: "Write Research Paper",
    icon: GraduationCap,
    desc: "10-page thesis with bibliography",
    defaultDays: 10,
    hours: 3,
    context: "Focus on primary sources. Needs standard revisions, outline, drafting, proofreading."
  },
  {
    title: "Launch SaaS Web App",
    icon: Laptop,
    desc: "Full-stack MVP with database",
    defaultDays: 14,
    hours: 5,
    context: "React + Express stack. Include landing page, database integration, basic user auth, and final deployment."
  },
  {
    title: "Prep for Technical Exam",
    icon: BookOpen,
    desc: "Study plan & mock exams",
    defaultDays: 20,
    hours: 2,
    context: "Need to review 6 core modules, solve practice questions, and take at least 3 full mock exams."
  },
  {
    title: "Product Launch Campaign",
    icon: Target,
    desc: "Social media & email marketing",
    defaultDays: 7,
    hours: 4,
    context: "Draft 5 emails, design 10 social graphics, set up automation sequence, and launch paid ad trials."
  }
];

export default function ProjectInput({ onSubmit, isLoading }: ProjectInputProps) {
  const [projectName, setProjectName] = useState('');
  const [deadline, setDeadline] = useState('');
  const [dailyHours, setDailyHours] = useState(3);
  const [context, setContext] = useState('');

  // Apply template values
  const applyTemplate = (tpl: typeof TEMPLATES[0]) => {
    setProjectName(tpl.title);
    setDailyHours(tpl.hours);
    setContext(tpl.context);
    
    // Calculate a relative deadline date
    const targetDate = new Date();
    targetDate.setDate(targetDate.getDate() + tpl.defaultDays);
    const dateString = targetDate.toISOString().split('T')[0];
    setDeadline(dateString);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectName.trim() || !deadline) return;
    onSubmit({
      project_name: projectName,
      deadline,
      daily_hours_allocated: dailyHours,
      additional_context: context
    });
  };

  // Get current date as minimum for calendar picker
  const todayString = new Date().toISOString().split('T')[0];

  return (
    <div className="max-w-4xl mx-auto px-4 py-8">
      <div className="text-center mb-10">
        <div className="inline-flex items-center gap-2 bg-slate-900 text-white px-3 py-1 rounded text-xs font-bold uppercase tracking-[0.2em] mb-4 select-none">
          <Sparkles className="w-3.5 h-3.5 text-blue-400" />
          GUARDIAN SYSTEM CORE
        </div>
        <h1 className="text-3xl md:text-4xl font-black text-slate-950 tracking-tight mb-2">
          Deadline Guardian AI
        </h1>
        <p className="text-slate-500 max-w-lg mx-auto text-sm leading-relaxed">
          Input your goal and deadline. The Guardian breaks down critical milestones, estimates effort, and maps an optimized daily schedule.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
        {/* Templates Panel */}
        <div className="md:col-span-4 space-y-4 order-2 md:order-1">
          <h2 className="text-xs font-bold uppercase tracking-[0.25em] text-slate-400 mb-2">
            Target Scenarios
          </h2>
          <div className="grid grid-cols-1 gap-3">
            {TEMPLATES.map((tpl, i) => {
              const Icon = tpl.icon;
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => applyTemplate(tpl)}
                  className="w-full text-left p-4 rounded bg-white border border-slate-200 hover:border-blue-600 transition-all duration-200 group flex items-start gap-3 cursor-pointer"
                >
                  <div className="p-2 rounded bg-slate-50 text-slate-700 group-hover:bg-blue-600 group-hover:text-white transition-colors duration-200 shrink-0">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide group-hover:text-blue-600">
                      {tpl.title}
                    </h3>
                    <p className="text-[11px] text-slate-400 mt-1 italic">
                      {tpl.desc}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Input Form */}
        <div className="md:col-span-8 bg-white border border-slate-200 rounded p-6 md:p-8 order-1 md:order-2">
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Project Goal */}
            <div>
              <label htmlFor="goalInput" className="block text-xs font-bold uppercase tracking-[0.15em] text-slate-400 mb-2">
                Project Name / Goal description
              </label>
              <textarea
                id="goalInput"
                required
                disabled={isLoading}
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                placeholder="e.g., Cloud Infrastructure Migration"
                className="w-full px-4 py-3 rounded border border-slate-200 focus:outline-none focus:border-blue-600 bg-slate-50/50 text-slate-900 placeholder-slate-400 text-sm transition-colors font-medium resize-none leading-normal"
                rows={2}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Deadline Date */}
              <div>
                <label htmlFor="deadline" className="block text-xs font-bold uppercase tracking-[0.15em] text-slate-400 mb-2 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-slate-400" />
                  Target Deadline
                </label>
                <input
                  id="deadline"
                  type="date"
                  required
                  disabled={isLoading}
                  value={deadline}
                  min={todayString}
                  onChange={(e) => setDeadline(e.target.value)}
                  className="w-full px-4 py-2.5 rounded border border-slate-200 focus:outline-none focus:border-blue-600 bg-slate-50/50 text-slate-900 text-sm font-mono transition-colors"
                />
              </div>

              {/* Working capacity */}
              <div>
                <label htmlFor="dailyHours" className="block text-xs font-bold uppercase tracking-[0.15em] text-slate-400 mb-2 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                  Daily Capacity Limit
                </label>
                <div className="flex items-center gap-3">
                  <input
                    id="dailyHours"
                    type="range"
                    min="1"
                    max="12"
                    disabled={isLoading}
                    value={dailyHours}
                    onChange={(e) => setDailyHours(parseInt(e.target.value, 10))}
                    className="flex-1 h-1 bg-slate-200 rounded appearance-none cursor-pointer accent-blue-600"
                  />
                  <span className="text-xs font-bold text-slate-800 w-16 text-right bg-slate-100 px-2 py-1 rounded font-mono">
                    {dailyHours} {dailyHours === 1 ? 'HR' : 'HRS'}/DAY
                  </span>
                </div>
              </div>
            </div>

            {/* Custom context */}
            <div>
              <label htmlFor="context" className="block text-xs font-bold uppercase tracking-[0.15em] text-slate-400 mb-2">
                Timeline context or core obstacles (optional)
              </label>
              <textarea
                id="context"
                rows={3}
                disabled={isLoading}
                value={context}
                onChange={(e) => setContext(e.target.value)}
                placeholder="Include details: e.g., 'Third-party sign-off pending', 'Delegate to junior staff', or 'Work only in morning focus blocks'..."
                className="w-full px-4 py-3 rounded border border-slate-200 focus:outline-none focus:border-blue-600 bg-slate-50/50 text-slate-900 placeholder-slate-400 text-sm transition-colors resize-none leading-relaxed"
              />
            </div>

            {/* Submit button */}
            <button
              id="generatePlanBtn"
              type="submit"
              disabled={isLoading || !projectName.trim() || !deadline}
              className="w-full py-3.5 px-6 rounded bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold uppercase tracking-[0.2em] transition-all duration-200 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isLoading ? (
                <>
                  <svg className="animate-spin h-4 w-4 text-white" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                  </svg>
                  <span>ANALYZING TIMELINE PROTOCOLS...</span>
                </>
              ) : (
                <>
                  <span>Consult the Guardian</span>
                  <ChevronRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
