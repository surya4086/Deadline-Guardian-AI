# 🛡️ Deadline Guardian AI

An AI-powered deadline assistant that breaks down complex project goals, estimates required effort, prioritizes tasks, and designs customized daily plans to prevent timeline risk.

---

## 🌟 Core Features

### 1. 📋 AI-Driven Task & Milestone Planner
- **Intelligent Deconstruction**: Input your project name, description, and target deadline, and Gemini will automatically decompose your goals into structured milestones and tasks.
- **Effort & Risk Estimation**: Receive instant time estimates and risk assessments for each phase of your plan.
- **Interactive Progress Controls**: Mark tasks as complete, track milestone execution, and monitor your visual progress bar in real time.

### 2. 💼 Guardian Workspace & Advanced Integration Tools
- **📁 Google Drive Folder Provisioner**: Instantly create clean project directory hierarchies (folders for *Notes*, *Design*, *Documents*, *Screenshots*, and *Progress Reports*) to organize files seamlessly.
- **🎙️ Voice Command Center**: Control your project hands-free. Speak commands naturally to mark tasks complete, update progress, or ask for remaining effort.
- **📝 Gemini Meeting Notes Summarizer**: Paste chaotic team transcription logs or brief meeting highlights to instantly extract milestones and append them to your active tasks.
- **📧 Email Assignment Parser**: Forward or paste assignment briefings from clients, professors, or managers. Gemini will automatically synthesize a complete project schedule, set milestones, and rate timeline risk levels.
- **🗺️ Google Office Commute Planner**: Ensure you never miss a milestone presentation. Estimate exact travel and recommended departure times with dynamic transit advice.
- **📊 AI Weekly Performance Auditor**: Audit active projects against your deadlines. Get calculated efficiency rates, worked hour allocations, and specific mitigation advice with downloadable plain-text reports.

### 3. 🧠 Work Habits Analysis & Coach
- **Habits Evaluation**: Feed your daily work styles (e.g., focus duration, sleep patterns, distraction profiles) into the analyzer.
- **Strategic Advisory**: Consult the Coach to receive targeted feedback and tailored behavioral changes to optimize your focus and protect your timeline.

### 4. 🔔 Smart Notification Feed
- **Success Probabilities**: Instead of plain notification alerts, the Guardian computes real-time success probabilities and directly calculates the exact cost or timeline impact of any delay.

---

## 🛠️ Technology Stack

- **Frontend**: React 18+, TypeScript, Tailwind CSS for beautiful modern UI.
- **Animations**: Fluid layouts powered by `motion/react`.
- **Backend Server**: Full-stack Express integration running over Node.js.
- **AI Core**: Advanced Gemini models orchestrated via `@google/genai` TypeScript SDK.
- **Database**: Dual local/remote synchronization engine using browser `localStorage` and Google Firebase Firestore / Authentication.

---

## 🚀 Getting Started

### Prerequisites
- Node.js installed on your machine.
- Environment configurations specified in `.env` (refer to `.env.example`).

### Installation
```bash
npm install
```

### Run Development Server
```bash
npm run dev
```

### Build for Production
```bash
npm run build
```

---

*Designed and engineered with absolute visual craft, utilizing clean typography pairings, spacious layouts, and advanced analytical AI integrations.*
