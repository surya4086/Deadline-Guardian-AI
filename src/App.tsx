import React, { useState, useEffect } from 'react';
import { ProjectPlan, Task, DailyWorkSession } from './types';
import ProjectInput from './components/ProjectInput';
import Dashboard from './components/Dashboard';
import { AlertCircle, History, Trash2, Calendar, ShieldCheck, Clock, LogIn, LogOut, CheckCircle2, User as UserIcon } from 'lucide-react';
import { auth, signInWithGoogle, logout as firebaseLogout, db, User, getAccessToken } from './firebase';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc, setDoc, onSnapshot } from 'firebase/firestore';

let completedTasks = 0;
let totalTasks = 0;

function updateProgress() {
  const total = document.querySelectorAll(".task-checkbox").length || totalTasks;
  const checked = document.querySelectorAll(".task-checkbox:checked").length;
  const percentage = total > 0 ? Math.round((checked / total) * 100) : 0;
  const el = document.getElementById("completionPercent");
  if (el) {
    el.textContent = percentage + "%";
  }
  const bar = document.getElementById("progressBar");
  if (bar) {
    (document.getElementById("progressBar") as HTMLElement).style.width = percentage + "%";
  }
  // Trigger AI Risk Agent
  if (typeof (window as any).calculateRisk === "function") {
    (window as any).calculateRisk();
  }
}
(window as any).updateProgress = updateProgress;

export default function App() {
  const [savedProjects, setSavedProjects] = useState<ProjectPlan[]>([]);
  const [activeProject, setActiveProject] = useState<ProjectPlan | null>(null);
  const [user, setUser] = useState<User | null>(null);
  
  // Async operations state
  const [isLoading, setIsLoading] = useState(false);
  const [isCorrectingLoading, setIsCorrectingLoading] = useState(false);
  const [correctionsResult, setCorrectionsResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // AI Risk Agent State
  const [riskAssessment, setRiskAssessment] = useState<{
    risk: string;
    delay: string;
    confidence: number;
    reason: string;
    risk_level: string;
    delay_probability: string;
    expected_delay: string;
    recommendation: string;
    root_cause?: string;
    main_bottleneck?: string;
  } | null>(null);
  const [isRiskLoading, setIsRiskLoading] = useState(false);

  const handleSignIn = async () => {
    try {
      setError(null);
      await signInWithGoogle();
    } catch (err: any) {
      console.error("Sign-in failed:", err);
      setError("Sign-in failed: " + err.message);
    }
  };

  const handleSignOut = async () => {
    try {
      setError(null);
      await firebaseLogout();
    } catch (err: any) {
      console.error("Sign-out failed:", err);
      setError("Sign-out failed: " + err.message);
    }
  };

  // Listen to Firebase Auth state changes
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      if (currentUser) {
        let localProjects: ProjectPlan[] = [];
        try {
          const saved = localStorage.getItem('deadline_guardian_projects');
          if (saved) localProjects = JSON.parse(saved);
        } catch (err) {
          console.error(err);
        }

        try {
          // Fetch existing from Firestore
          const userDocRef = doc(db, 'users', currentUser.uid);
          const docSnap = await getDoc(userDocRef);
          
          if (docSnap.exists()) {
            const data = docSnap.data();
            if (data && Array.isArray(data.projects)) {
              // Merge or use Firestore projects
              if (data.projects.length > 0) {
                setSavedProjects(data.projects);
                
                // Maintain activeProject reference if it still exists
                if (activeProject) {
                  const found = data.projects.find((p: any) => p.id === activeProject.id);
                  if (found) {
                    setActiveProject(found);
                  }
                }
              } else if (localProjects.length > 0) {
                await setDoc(userDocRef, { projects: localProjects }, { merge: true });
                setSavedProjects(localProjects);
              }
            }
          } else if (localProjects.length > 0) {
            await setDoc(userDocRef, { projects: localProjects }, { merge: true });
            setSavedProjects(localProjects);
          }
        } catch (firestoreErr) {
          console.warn("Firestore offline fallback activated:", firestoreErr);
          // Fall back completely to local storage projects
          if (localProjects.length > 0) {
            setSavedProjects(localProjects);
          }
        }
      } else {
        // Logged out: fallback to localStorage
        try {
          const saved = localStorage.getItem('deadline_guardian_projects');
          if (saved) {
            setSavedProjects(JSON.parse(saved));
          } else {
            setSavedProjects([]);
          }
        } catch (err) {
          console.error(err);
        }
      }
    });
    return () => unsubscribe();
  }, [activeProject?.id]);

  // Real-time listener for synced projects across devices when authenticated
  useEffect(() => {
    if (!user) return;
    
    const userDocRef = doc(db, 'users', user.uid);
    const unsubscribe = onSnapshot(userDocRef, (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        if (data && Array.isArray(data.projects)) {
          setSavedProjects(data.projects);
          
          if (activeProject) {
            const found = data.projects.find((p: any) => p.id === activeProject.id);
            if (found) {
              setActiveProject(found);
            }
          }
        }
      }
    }, (err) => {
      console.error("Firestore sync subscription error:", err);
    });

    return () => unsubscribe();
  }, [user, activeProject?.id]);

  // Load from localStorage on mount
  useEffect(() => {
    (window as any).setRiskAssessment = (val: any) => {
      (window as any).lastRiskAssessment = val;
      setRiskAssessment(val);
    };
    try {
      const saved = localStorage.getItem('deadline_guardian_projects');
      if (saved) {
        setSavedProjects(JSON.parse(saved));
      }
    } catch (err) {
      console.error("Error reading from localStorage", err);
    }
    return () => {
      delete (window as any).setRiskAssessment;
    };
  }, []);

  // Update global/window-level completedTasks and totalTasks variables on project changes
  useEffect(() => {
    if (activeProject) {
      completedTasks = activeProject.tasks.filter(t => t.completed).length;
      totalTasks = activeProject.tasks.length;
    } else {
      completedTasks = 0;
      totalTasks = 0;
    }
    (window as any).completedTasks = completedTasks;
    (window as any).totalTasks = totalTasks;

    const handleCheckboxChange = (e: Event) => {
      const target = e.target as HTMLElement;
      if (target && target.classList && target.classList.contains("task-checkbox")) {
        updateProgress();
      }
    };

    document.addEventListener("change", handleCheckboxChange);

    // Initial update
    updateProgress();

    return () => {
      document.removeEventListener("change", handleCheckboxChange);
    };
  }, [activeProject]);

  // AI Risk Agent Implementation
  useEffect(() => {
    const calculateRisk = async () => {
      const completionEl = document.getElementById("completionPercent");
      const completion = completionEl ? completionEl.textContent : "0%";
      
      const projectTitleEl = document.getElementById("projectTitle");
      const projectTitle = projectTitleEl ? projectTitleEl.textContent : (activeProject?.project_name || "");

      const deadline = activeProject?.deadline || "";

      if (!projectTitle) return;

      // Calculate days remaining dynamically for a human-readable "X days" output
      let daysRemainingNum = 4;
      let daysRemainingStr = "unspecified";
      if (deadline) {
        const now = new Date().getTime();
        const target = new Date(deadline + 'T23:59:59').getTime();
        const difference = target - now;
        daysRemainingNum = Math.max(0, Math.ceil(difference / (1000 * 60 * 60 * 24)));
        daysRemainingStr = `${daysRemainingNum} days`;
      }

      const remainingTasksNames = activeProject?.tasks
        .filter(t => !t.completed)
        .map(t => t.task)
        .join('\n') || 'None';

      const prompt = `You are a project risk analyst.

Deadline:
${daysRemainingStr}

Completed:
${completion}

Remaining:
${remainingTasksNames}

Estimate
• risk
• expected delay
• confidence
• reason

Return JSON only.`;

      setIsRiskLoading(true);
      try {
        const response = await fetch("/api/orchestrate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "toggle_task",
            payload: {
              prompt,
              projectTitle,
              deadline,
              completionPercent: completion,
              remainingTasks: remainingTasksNames,
              remainingTasksCount: activeProject?.tasks.filter(t => !t.completed).length,
              daysRemaining: daysRemainingNum,
              tasks: activeProject?.tasks
            }
          }),
        });
        if (response.ok) {
          const data = await response.json();
          if (data.riskAssessment) {
            setRiskAssessment(data.riskAssessment);
          }
          if (data.recoveryPlan && (window as any).setRecoveryPlan) {
            (window as any).setRecoveryPlan(data.recoveryPlan);
          } else if (!data.recoveryPlan && (window as any).setRecoveryPlan) {
            (window as any).setRecoveryPlan(null);
          }
          if (data.executiveAssistant && (window as any).setExecutiveAssistant) {
            (window as any).setExecutiveAssistant(data.executiveAssistant);
          }
        } else {
          console.error("Failed to calculate risk via Orchestrator");
        }
      } catch (err) {
        console.error("Error calling orchestrator endpoint:", err);
      } finally {
        setIsRiskLoading(false);
      }
    };

    (window as any).calculateRisk = calculateRisk;

    if (activeProject) {
      // Delay briefly to allow the DOM elements to finish rendering
      const timer = setTimeout(() => {
        calculateRisk();
      }, 300);
      return () => {
        clearTimeout(timer);
        delete (window as any).calculateRisk;
      };
    }

    return () => {
      delete (window as any).calculateRisk;
    };
  }, [activeProject]);

  // Save to localStorage and sync to Firestore if authenticated
  const saveProjects = async (projects: ProjectPlan[]) => {
    try {
      setSavedProjects(projects);
      localStorage.setItem('deadline_guardian_projects', JSON.stringify(projects));
      
      if (user) {
        const userDocRef = doc(db, 'users', user.uid);
        await setDoc(userDocRef, { projects }, { merge: true });
      }
    } catch (err) {
      console.error("Error saving projects to cloud", err);
    }
  };

  // Create a new plan from inputs
  const handleCreatePlan = async (formData: {
    project_name: string;
    deadline: string;
    daily_hours_allocated: number;
    additional_context: string;
  }) => {
    setIsLoading(true);
    setError(null);
    setCorrectionsResult(null);

    try {
      // Try to fetch existing calendar events to check for conflicts
      let existing_events: any[] = [];
      const token = getAccessToken();
      if (token) {
        try {
          const timeMin = new Date().toISOString();
          const timeMax = new Date(formData.deadline + 'T23:59:59').toISOString();
          const url = `https://www.googleapis.com/calendar/v3/calendars/primary/events?timeMin=${encodeURIComponent(timeMin)}&timeMax=${encodeURIComponent(timeMax)}&singleEvents=true&orderBy=startTime`;
          const res = await fetch(url, {
            headers: { Authorization: `Bearer ${token}` }
          });
          if (res.ok) {
            const data = await res.json();
            existing_events = (data.items || []).map((item: any) => ({
              summary: item.summary || 'Untitled Event',
              start: item.start || '',
              end: item.end || '',
            }));
          }
        } catch (calErr) {
          console.error("Failed to pre-fetch calendar events for conflict checking:", calErr);
        }
      }

      const response = await fetch('/api/orchestrate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: "generate_plan",
          payload: {
            ...formData,
            existing_events,
            currentTime: new Date().toISOString()
          }
        }),
      });

      if (!response.ok) {
        const errData = await response.json();
        throw new Error(errData.error || "Failed to communicate with Deadline Guardian AI backend.");
      }

      const rawPlan = await response.json();

      // Transform and supplement the raw tasks with interactive fields
      const formattedTasks: Task[] = (rawPlan.milestones || rawPlan.tasks || []).map((t: any, index: number) => ({
        id: `task_${Date.now()}_${index}`,
        task: t.task || 'Unnamed milestone',
        priority: t.priority || 'Medium',
        estimated_hours: parseFloat(t.hours || t.estimated_hours) || 2,
        completed: false,
      }));

      // Transform daily work sessions
      const formattedSessions: DailyWorkSession[] = (rawPlan.daily_work_sessions || []).map((s: any) => ({
        date: s.date,
        task: s.task,
        start_time: s.start_time?.substring(0, 5) || '19:00',
        end_time: s.end_time?.substring(0, 5) || '22:00',
        conflict_warning: s.conflict_detected ? s.conflict_details : undefined,
        synced: false,
      }));

      // Store Progress
      totalTasks = (rawPlan.milestones || []).length;
      completedTasks = 0;
      (window as any).totalTasks = totalTasks;
      (window as any).completedTasks = completedTasks;

      let dailyPlanStr = '';
      if (Array.isArray(rawPlan.daily_plan)) {
        dailyPlanStr = rawPlan.daily_plan.join('\n\n');
      } else {
        dailyPlanStr = rawPlan.daily_plan || 'No daily schedule could be synthesized.';
      }

      const newProject: ProjectPlan = {
        id: `proj_${Date.now()}`,
        project_name: rawPlan.project_name || formData.project_name,
        deadline: rawPlan.deadline || formData.deadline,
        tasks: formattedTasks,
        risk_level: rawPlan.risk_level || 'Medium',
        daily_plan: dailyPlanStr,
        created_at: new Date().toISOString(),
        daily_hours_allocated: formData.daily_hours_allocated,
        workload_hours: rawPlan.workload_hours || `${formattedTasks.reduce((acc, curr) => acc + curr.estimated_hours, 0)} hours`,
        agent_logs: rawPlan.agent_logs || [],
        daily_work_sessions: formattedSessions,
      };

      const updated = [newProject, ...savedProjects];
      saveProjects(updated);
      setActiveProject(newProject);
    } catch (err: any) {
      setError(err.message || "An unexpected error occurred during analysis.");
    } finally {
      setIsLoading(false);
    }
  };

  // Add a task in dashboard
  const handleAddTask = (taskData: Omit<Task, 'id' | 'completed'>) => {
    if (!activeProject) return;

    const newTask: Task = {
      ...taskData,
      id: `task_${Date.now()}`,
      completed: false
    };

    const updatedTasks = [...activeProject.tasks, newTask];
    const updatedProject = {
      ...activeProject,
      tasks: updatedTasks
    };

    setActiveProject(updatedProject);
    
    const updatedProjectsList = savedProjects.map(p => 
      p.id === activeProject.id ? updatedProject : p
    );
    saveProjects(updatedProjectsList);
  };

  // Toggle completed status of task
  const handleToggleTask = (taskId: string) => {
    if (!activeProject) return;

    const updatedTasks = activeProject.tasks.map(t => 
      t.id === taskId ? { ...t, completed: !t.completed } : t
    );

    const updatedProject = {
      ...activeProject,
      tasks: updatedTasks
    };

    setActiveProject(updatedProject);

    const updatedProjectsList = savedProjects.map(p => 
      p.id === activeProject.id ? updatedProject : p
    );
    saveProjects(updatedProjectsList);
  };

  // Delete a task
  const handleDeleteTask = (taskId: string) => {
    if (!activeProject) return;

    const updatedTasks = activeProject.tasks.filter(t => t.id !== taskId);
    const updatedProject = {
      ...activeProject,
      tasks: updatedTasks
    };

    setActiveProject(updatedProject);

    const updatedProjectsList = savedProjects.map(p => 
      p.id === activeProject.id ? updatedProject : p
    );
    saveProjects(updatedProjectsList);
  };

  // Edit a task's fields
  const handleEditTask = (taskId: string, updatedFields: Partial<Omit<Task, 'id'>>) => {
    if (!activeProject) return;

    const updatedTasks = activeProject.tasks.map(t => 
      t.id === taskId ? { ...t, ...updatedFields } : t
    );

    const updatedProject = {
      ...activeProject,
      tasks: updatedTasks
    };

    setActiveProject(updatedProject);

    const updatedProjectsList = savedProjects.map(p => 
      p.id === activeProject.id ? updatedProject : p
    );
    saveProjects(updatedProjectsList);
  };

  // Update arbitrary project fields (e.g. last_opened_at)
  const handleUpdateProjectFields = (fields: Partial<ProjectPlan>) => {
    if (!activeProject) return;

    const updatedProject = {
      ...activeProject,
      ...fields
    };

    setActiveProject(updatedProject);

    const updatedProjectsList = savedProjects.map(p => 
      p.id === activeProject.id ? updatedProject : p
    );
    saveProjects(updatedProjectsList);
  };

  const handleImportProject = (importedProj: ProjectPlan) => {
    const updated = [importedProj, ...savedProjects];
    saveProjects(updated);
    setActiveProject(importedProj);
  };

  // Trigger corrective recommendations
  const handleRequestCorrections = async (progressNotes: string) => {
    if (!activeProject) return;

    setIsCorrectingLoading(true);
    setCorrectionsResult(null);

    try {
      const response = await fetch('/api/suggest-corrections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project_name: activeProject.project_name,
          deadline: activeProject.deadline,
          tasks: activeProject.tasks,
          progress_summary: progressNotes,
          daily_hours_allocated: activeProject.daily_hours_allocated,
        }),
      });

      if (!response.ok) {
        throw new Error("Unable to fetch corrective strategies from Gemini.");
      }

      const data = await response.json();
      setCorrectionsResult(data.suggestions);
    } catch (err: any) {
      setCorrectionsResult(`### Warning: Recovery Protocol Unsuccessful\n\n${err.message || 'The Guardian encountered an error while formulating corrective recommendations. Please check your connectivity and try again.'}`);
    } finally {
      setIsCorrectingLoading(false);
    }
  };

  // Back to input page
  const handleBackToForm = () => {
    setActiveProject(null);
    setCorrectionsResult(null);
    setError(null);
  };

  // Select a historical project
  const handleSelectProject = (project: ProjectPlan) => {
    setActiveProject(project);
    setCorrectionsResult(null);
    setError(null);
  };

  // Delete an entire project
  const handleDeleteProject = (projectId: string, e: React.MouseEvent) => {
    e.stopPropagation(); // prevent opening the project when deleting
    const updated = savedProjects.filter(p => p.id !== projectId);
    saveProjects(updated);
    if (activeProject && activeProject.id === projectId) {
      setActiveProject(null);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col antialiased">
      {/* Header bar */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-50 py-5 px-6">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="w-3 h-3 rounded-full bg-blue-600 animate-pulse"></span>
            <div>
              <h1 className="text-lg md:text-xl font-bold tracking-tight text-slate-900">Deadline Guardian AI</h1>
              <p className="text-[9px] md:text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400 mt-0.5">
                {activeProject ? `ACTIVE GOAL: ${activeProject.project_name}` : "TIMELINE RISK ENGINE"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4">
            {user ? (
              <div className="flex items-center gap-2 text-xs bg-slate-50 border border-slate-100 pl-2 pr-3 py-1.5 rounded-full shadow-sm">
                {user.photoURL ? (
                  <img 
                    src={user.photoURL} 
                    alt="User" 
                    referrerPolicy="no-referrer"
                    className="w-5 h-5 rounded-full border border-blue-200" 
                  />
                ) : (
                  <div className="w-5 h-5 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center font-bold text-[10px]">
                    {(user.displayName || "U")[0]}
                  </div>
                )}
                <span className="text-slate-700 font-semibold max-w-[100px] truncate">{user.displayName || "User"}</span>
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                <button 
                  onClick={handleSignOut}
                  className="text-[9px] font-extrabold text-slate-400 hover:text-rose-600 uppercase tracking-widest transition-colors pl-1.5 cursor-pointer"
                  title="Sign Out"
                >
                  Logout
                </button>
              </div>
            ) : (
              <button
                onClick={handleSignIn}
                className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-[10px] uppercase tracking-widest rounded-lg transition-all flex items-center gap-1.5 cursor-pointer shadow-sm active:scale-95"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Sign In</span>
              </button>
            )}
            
            <div className="hidden md:flex items-center gap-2 text-xs font-bold tracking-widest text-slate-400 uppercase">
              <span>SYSTEM STATUS:</span>
              <span className="text-blue-600 font-mono font-bold">ONLINE</span>
            </div>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 pb-16">
        {error && (
          <div className="max-w-4xl mx-auto px-4 mt-6">
            <div className="bg-rose-50 border border-rose-200 text-rose-800 p-4 rounded-lg flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-rose-600 mt-0.5 shrink-0" />
              <div>
                <h3 className="font-bold text-sm">Consultation Failed</h3>
                <p className="text-xs text-rose-700 mt-1 leading-relaxed">{error}</p>
              </div>
            </div>
          </div>
        )}

        {activeProject ? (
          /* Active Dashboard View */
          <Dashboard
            project={activeProject}
            user={user}
            onBack={handleBackToForm}
            onAddTask={handleAddTask}
            onToggleTask={handleToggleTask}
            onDeleteTask={handleDeleteTask}
            onEditTask={handleEditTask}
            onUpdateProjectFields={handleUpdateProjectFields}
            onRequestCorrections={handleRequestCorrections}
            isCorrectingLoading={isCorrectingLoading}
            correctionsResult={correctionsResult}
            onResetCorrections={() => setCorrectionsResult(null)}
            riskAssessment={riskAssessment}
            isRiskLoading={isRiskLoading}
            onImportProject={handleImportProject}
          />
        ) : (
          /* Landing Form & History List View */
          <div className="space-y-8">
            {/* Google Authentication Section */}
            <div className="max-w-4xl mx-auto px-4 mt-6">
              <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm flex flex-col md:flex-row items-stretch justify-between gap-6">
                {!user ? (
                  <>
                    <div className="space-y-2 flex-1 max-w-md">
                      <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                        <UserIcon className="w-5 h-5 text-blue-600" />
                        Secure Cloud Access
                      </h2>
                      <p className="text-xs text-slate-500 leading-relaxed">
                        Sign in with Google to securely persist your project histories, sync schedules in real-time across devices, and unlock a personalized project health tracking dashboard.
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2">
                        <div className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-500 bg-slate-50 px-2.5 py-1.5 rounded border border-slate-100">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                          <span>Personalized</span>
                        </div>
                        <div className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-500 bg-slate-50 px-2.5 py-1.5 rounded border border-slate-100">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                          <span>Save History</span>
                        </div>
                        <div className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-500 bg-slate-50 px-2.5 py-1.5 rounded border border-slate-100">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                          <span>Device Sync</span>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center justify-center shrink-0">
                      <button
                        onClick={handleSignIn}
                        className="w-full md:w-auto px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs uppercase tracking-widest rounded-lg shadow-sm transition-all flex items-center justify-center gap-2.5 cursor-pointer active:scale-95"
                      >
                        <LogIn className="w-4 h-4" />
                        Sign In with Google
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex items-center gap-4 flex-1">
                      {user.photoURL ? (
                        <img 
                          src={user.photoURL} 
                          alt="Profile" 
                          referrerPolicy="no-referrer"
                          className="w-14 h-14 rounded-full border-2 border-blue-500/20 shadow-inner shrink-0" 
                        />
                      ) : (
                        <div className="w-14 h-14 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center font-bold text-xl shrink-0">
                          {(user.displayName || "U")[0]}
                        </div>
                      )}
                      <div className="space-y-1.5">
                        <div className="text-base font-bold text-slate-900 flex items-center gap-1">
                          👋 Welcome, <span className="text-blue-600">{user.displayName || "Developer"}</span>
                        </div>
                        <div className="text-xs text-slate-500 font-medium">
                          Email: <span className="font-mono text-slate-700 font-semibold">{user.email}</span>
                        </div>
                      </div>
                    </div>
                    
                    <div className="border-t md:border-t-0 md:border-l border-slate-100 pt-4 md:pt-0 md:pl-6 flex-1 max-w-sm flex flex-col justify-center">
                      <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-2">
                        Active Benefits
                      </div>
                      <ul className="space-y-1.5 text-xs text-slate-600 font-semibold">
                        <li className="flex items-center gap-2">
                          <span className="text-emerald-500 font-bold">✓</span> Personalized experience
                        </li>
                        <li className="flex items-center gap-2">
                          <span className="text-emerald-500 font-bold">✓</span> Save project history
                        </li>
                        <li className="flex items-center gap-2">
                          <span className="text-emerald-500 font-bold">✓</span> Sync across devices
                        </li>
                      </ul>
                    </div>

                    <div className="flex items-center justify-center shrink-0 border-t md:border-0 pt-4 md:pt-0">
                      <button
                        onClick={handleSignOut}
                        className="w-full md:w-auto px-4 py-2.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 font-extrabold text-[10px] uppercase tracking-widest rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer active:scale-95 shadow-sm"
                      >
                        <LogOut className="w-4 h-4 text-slate-400" />
                        Sign Out
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>

            <ProjectInput onSubmit={handleCreatePlan} isLoading={isLoading} />

            {/* Historical Projects Shelf */}
            {savedProjects.length > 0 && !isLoading && (
              <div className="max-w-4xl mx-auto px-4">
                <div className="border-t border-slate-200 pt-8">
                  <h2 className="text-xs font-bold uppercase tracking-[0.2em] text-slate-400 mb-6 flex items-center gap-2">
                    <History className="w-3.5 h-3.5" />
                    Tracked Deadline Vault
                  </h2>
                  
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {savedProjects.map((p) => {
                      const completedCount = p.tasks.filter(t => t.completed).length;
                      const totalCount = p.tasks.length;
                      const pct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

                      return (
                        <div
                          key={p.id}
                          onClick={() => handleSelectProject(p)}
                          className="p-6 bg-white border border-slate-200 border-l-2 border-l-blue-600 hover:border-slate-800 cursor-pointer transition-all duration-250 group relative"
                        >
                          <div className="flex justify-between items-start gap-4">
                            <div className="space-y-1 flex-1">
                              <h3 className="text-sm font-bold text-slate-900 leading-snug group-hover:text-slate-950 truncate">
                                {p.project_name}
                              </h3>
                              <div className="flex items-center gap-1.5 text-xs text-slate-400">
                                <Calendar className="w-3.5 h-3.5 text-slate-300" />
                                <span className="font-mono text-[11px] text-slate-500">Deadline: {p.deadline}</span>
                              </div>
                            </div>
                            
                            <button
                              onClick={(e) => handleDeleteProject(p.id, e)}
                              className="p-1.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer opacity-0 group-hover:opacity-100 focus:opacity-100"
                              title="Delete project"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>

                          <div className="mt-5 space-y-1.5">
                            <div className="flex justify-between text-[11px] font-bold text-slate-400">
                              <span className="uppercase tracking-wider">Plan Progress</span>
                              <span className="text-slate-800 font-mono">{pct}%</span>
                            </div>
                            <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-blue-600 rounded-full"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Footer Status Bar with Clean Minimalism Look */}
      <footer className="h-14 bg-slate-900 text-white flex items-center justify-between px-6 md:px-8 text-[9px] md:text-[10px] font-bold tracking-[0.1em] uppercase">
        <div className="flex gap-6">
          <span className="text-slate-400 hidden sm:inline">STATUS: <span className="text-emerald-400 uppercase">Monitoring Active</span></span>
          <span className="text-slate-400">SYSTEM: <span className="text-white">v2.44 GUARDIAN_CORE</span></span>
        </div>
        <div className="flex gap-4">
          <span className="text-slate-300 hidden md:inline">Session ID: DG-8923-X</span>
          <span className="text-slate-400 lowercase font-normal italic">guaranteed deadline protocol</span>
        </div>
      </footer>
    </div>
  );
}
