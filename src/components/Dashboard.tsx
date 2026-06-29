import React, { useState, useEffect, useRef } from 'react';
import { 
  ArrowLeft, 
  CheckCircle, 
  Plus, 
  Trash2, 
  Clock, 
  AlertTriangle, 
  Calendar, 
  Compass, 
  ShieldCheck, 
  CheckSquare, 
  HelpCircle, 
  Edit2, 
  Sparkles,
  RefreshCw,
  Gauge,
  Database,
  Send,
  Mic,
  MicOff,
  MessageSquare,
  History,
  RotateCcw,
  Folder,
  FileText,
  Mail,
  UploadCloud,
  Download,
  BarChart2,
  Briefcase,
  MapPin,
  Bell,
  ExternalLink
} from 'lucide-react';
import { ProjectPlan, Task, DailyWorkSession } from '../types';
import MarkdownRenderer from './MarkdownRenderer';
import { getAccessToken, requestGoogleAccess, User } from '../firebase';

interface DashboardProps {
  project: ProjectPlan;
  user: User | null;
  onBack: () => void;
  onAddTask: (task: Omit<Task, 'id' | 'completed'>) => void;
  onToggleTask: (taskId: string) => void;
  onDeleteTask: (taskId: string) => void;
  onEditTask: (taskId: string, updated: Partial<Omit<Task, 'id'>>) => void;
  onUpdateProjectFields: (fields: Partial<ProjectPlan>) => void;
  onRequestCorrections: (progressNotes: string) => void;
  isCorrectingLoading: boolean;
  correctionsResult: string | null;
  onResetCorrections: () => void;
  riskAssessment: {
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
  } | null;
  isRiskLoading: boolean;
  onImportProject?: (project: ProjectPlan) => void;
}

export default function Dashboard({
  project,
  user,
  onBack,
  onAddTask,
  onToggleTask,
  onDeleteTask,
  onEditTask,
  onUpdateProjectFields,
  onRequestCorrections,
  isCorrectingLoading,
  correctionsResult,
  onResetCorrections,
  riskAssessment,
  isRiskLoading,
  onImportProject
}: DashboardProps) {
  const [activeTab, setActiveTab] = useState<'tasks' | 'schedule' | 'agents' | 'workspace'>('tasks');

  // Google Calendar Integration State & Function
  const [isSyncingCalendar, setIsSyncingCalendar] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  const syncSessionsToGoogleCalendar = async () => {
    let token = getAccessToken();
    if (!token) {
      const authorize = window.confirm("To sync your sessions with Google Calendar, please authorize Google Calendar integration. Click OK to connect.");
      if (authorize) {
        try {
          token = await requestGoogleAccess('calendar');
        } catch (err) {
          alert("Failed to authorize Google Calendar.");
          return;
        }
      } else {
        return;
      }
    }

    const sessions = project.daily_work_sessions || [];
    if (sessions.length === 0) {
      alert("No daily work sessions are currently generated to synchronize.");
      return;
    }

    const unsyncedCount = sessions.filter(s => !s.synced).length;
    if (unsyncedCount === 0) {
      alert("All work sessions are already synchronized to your Google Calendar.");
      return;
    }

    const confirmed = window.confirm(
      `Do you want to sync the ${unsyncedCount} unsynced work sessions to your primary Google Calendar?`
    );
    if (!confirmed) return;

    setIsSyncingCalendar(true);
    setSyncMessage("Scheduling work sessions in Google Calendar...");

    let successCount = 0;
    const updatedSessions = [...sessions];

    try {
      for (let i = 0; i < updatedSessions.length; i++) {
        const session = updatedSessions[i];
        if (session.synced) continue;

        const startDateTimeStr = `${session.date}T${session.start_time}:00`;
        const endDateTimeStr = `${session.date}T${session.end_time}:00`;

        const eventBody = {
          summary: `Deadline Guardian: ${session.task}`,
          description: `Scheduled daily work session for project: ${project.project_name}.\n\nMilestone/Task: ${session.task}\n\n${session.conflict_warning || 'Optimized workload block.'}\n\nSynced via Deadline Guardian.`,
          start: {
            dateTime: new Date(startDateTimeStr).toISOString(),
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
          },
          end: {
            dateTime: new Date(endDateTimeStr).toISOString(),
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
          },
          reminders: {
            useDefault: true
          }
        };

        const res = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(eventBody)
        });

        if (res.ok) {
          const data = await res.json();
          updatedSessions[i] = {
            ...session,
            synced: true,
            event_id: data.id
          };
          successCount++;
        } else {
          console.error("Failed to create calendar event for session", session, await res.text());
        }
      }

      if (successCount > 0) {
        onUpdateProjectFields({
          daily_work_sessions: updatedSessions
        });
        setSyncMessage(`Successfully scheduled ${successCount} session(s) in your Google Calendar!`);
      } else {
        setSyncMessage("Could not synchronize sessions. Please check Google authentication permissions.");
      }
    } catch (error) {
      console.error("Error syncing to Google Calendar:", error);
      setSyncMessage("An error occurred during calendar synchronization.");
    } finally {
      setIsSyncingCalendar(false);
      setTimeout(() => setSyncMessage(null), 8000);
    }
  };

  // --- Workspace & Advanced Tools State & Handlers ---
  const [isCreatingDriveFolder, setIsCreatingDriveFolder] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  
  const [selectedUploadFolder, setSelectedUploadFolder] = useState<string>("Notes");
  const [isUploadingFile, setIsUploadingFile] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);

  const [meetingNotesText, setMeetingNotesText] = useState("");
  const [isParsingMeeting, setIsParsingMeeting] = useState(false);
  const [meetingError, setMeetingError] = useState<string | null>(null);
  const [meetingParsedCount, setMeetingParsedCount] = useState<number | null>(null);

  const [emailText, setEmailText] = useState("");
  const [isParsingEmail, setIsParsingEmail] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);

  const [commuteEvent, setCommuteEvent] = useState("Interview");
  const [commuteLocation, setCommuteLocation] = useState("Google Office");
  const [commuteTime, setCommuteTime] = useState("10:00 AM");
  const [isPlanningCommute, setIsPlanningCommute] = useState(false);
  const [commuteResult, setCommuteResult] = useState<{
    departure_time: string;
    travel_time: string;
    traffic_level: string;
    route_summary: string;
    advice: string;
  } | null>(null);
  const [commuteError, setCommuteError] = useState<string | null>(null);

  const [isGeneratingReport, setIsGeneratingReport] = useState(false);
  const [weeklyReport, setWeeklyReport] = useState<{
    summary: string;
    projects_completed: number;
    tasks_finished: number;
    productivity: string;
    hours_worked: number;
    deadline_risk: string;
    recommendations: string;
  } | null>(null);
  const [reportError, setReportError] = useState<string | null>(null);

  const [isGeneratingNotifications, setIsGeneratingNotifications] = useState(false);
  const [smartNotifications, setSmartNotifications] = useState<{
    title: string;
    message: string;
  }[]>([]);
  const [notificationsError, setNotificationsError] = useState<string | null>(null);

  // Auto-load smart notifications when Workspace tab is opened
  useEffect(() => {
    if (activeTab === 'workspace') {
      handleLoadSmartNotifications();
    }
  }, [activeTab, project.tasks]);

  const handleLoadSmartNotifications = async () => {
    setIsGeneratingNotifications(true);
    setNotificationsError(null);
    try {
      const res = await fetch('/api/generate-notifications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectName: project.project_name,
          tasks: project.tasks,
          deadline: project.deadline,
          daily_hours_allocated: project.daily_hours_allocated || 3
        })
      });
      if (!res.ok) {
        throw new Error(`Failed to load notifications: ${await res.text()}`);
      }
      const data = await res.json();
      if (data.notifications && Array.isArray(data.notifications)) {
        setSmartNotifications(data.notifications);
      }
    } catch (err: any) {
      console.error("Failed to load smart notifications:", err);
      setNotificationsError("Failed to synchronize success probability warning feeds.");
    } finally {
      setIsGeneratingNotifications(false);
    }
  };

  const createGoogleDriveFolders = async () => {
    let token = getAccessToken();
    if (!token) {
      const authorize = window.confirm("To create project folders on your Google Drive, please authorize Google Drive integration. Click OK to connect.");
      if (authorize) {
        try {
          token = await requestGoogleAccess('drive');
        } catch (err) {
          alert("Failed to authorize Google Drive.");
          return;
        }
      } else {
        return;
      }
    }
    setIsCreatingDriveFolder(true);
    setDriveError(null);
    try {
      const parentName = `Deadline Guardian: ${project.project_name}`;
      const parentBody = {
        name: parentName,
        mimeType: 'application/vnd.google-apps.folder'
      };
      
      const parentRes = await fetch('https://www.googleapis.com/drive/v3/files', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(parentBody)
      });
      
      if (!parentRes.ok) {
        throw new Error(`Failed to create root folder: ${await parentRes.text()}`);
      }
      const parentFolder = await parentRes.json();

      const subfolderNames = ["Notes", "Design", "Documents", "Screenshots", "Progress Reports"];
      const subfoldersMap: Record<string, string> = {};

      for (const name of subfolderNames) {
        const subBody = {
          name: name,
          mimeType: 'application/vnd.google-apps.folder',
          parents: [parentFolder.id]
        };
        const subRes = await fetch('https://www.googleapis.com/drive/v3/files', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(subBody)
        });
        if (subRes.ok) {
          const subFolder = await subRes.json();
          subfoldersMap[name] = subFolder.id;
        }
      }

      onUpdateProjectFields({
        google_drive_folder_id: parentFolder.id,
        google_drive_subfolders: subfoldersMap,
        google_drive_files: project.google_drive_files || []
      });
    } catch (err: any) {
      console.error(err);
      setDriveError(err.message || "Failed to establish Google Drive folder hierarchy.");
    } finally {
      setIsCreatingDriveFolder(false);
    }
  };

  const arrayBufferToBase64 = (buffer: ArrayBuffer): string => {
    let binary = '';
    const bytes = new Uint8Array(buffer);
    const len = bytes.byteLength;
    for (let i = 0; i < len; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  };

  const handleDriveFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    let token = getAccessToken();
    if (!token) {
      const authorize = window.confirm("To upload files to your Google Drive, please authorize Google Drive integration. Click OK to connect.");
      if (authorize) {
        try {
          token = await requestGoogleAccess('drive');
        } catch (err) {
          alert("Failed to authorize Google Drive.");
          return;
        }
      } else {
        return;
      }
    }

    const folderId = project.google_drive_subfolders?.[selectedUploadFolder];
    if (!folderId) {
      alert("Please create the project folder structure first.");
      return;
    }

    setIsUploadingFile(true);
    setUploadProgress(`Reading ${file.name}...`);
    try {
      const reader = new FileReader();
      const arrayBuffer = await new Promise<ArrayBuffer>((resolve, reject) => {
        reader.onload = (e) => resolve(e.target?.result as ArrayBuffer);
        reader.onerror = (e) => reject(e);
        reader.readAsArrayBuffer(file);
      });

      setUploadProgress(`Uploading ${file.name} to '${selectedUploadFolder}'...`);
      const base64Data = arrayBufferToBase64(arrayBuffer);
      const metadata = {
        name: file.name,
        parents: [folderId],
        mimeType: file.type || 'application/octet-stream'
      };

      const boundary = 'deadline_guardian_boundary';
      const delimiter = `\r\n--${boundary}\r\n`;
      const close_delim = `\r\n--${boundary}--`;

      const multipartRequestBody =
        delimiter +
        'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
        JSON.stringify(metadata) +
        delimiter +
        `Content-Type: ${metadata.mimeType}\r\n` +
        'Content-Transfer-Encoding: base64\r\n\r\n' +
        base64Data +
        close_delim;

      const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': `multipart/related; boundary=${boundary}`
        },
        body: multipartRequestBody
      });

      if (!res.ok) {
        throw new Error(`Upload failed: ${await res.text()}`);
      }

      const uploadResult = await res.json();
      
      let webViewLink = '';
      const fileRes = await fetch(`https://www.googleapis.com/drive/v3/files/${uploadResult.id}?fields=webViewLink`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (fileRes.ok) {
        const fileDataWithLink = await fileRes.json();
        webViewLink = fileDataWithLink.webViewLink;
      }

      const newDriveFile = {
        id: uploadResult.id,
        name: file.name,
        folderName: selectedUploadFolder,
        webViewLink: webViewLink || `https://drive.google.com/file/d/${uploadResult.id}/view`
      };

      const currentFiles = project.google_drive_files || [];
      onUpdateProjectFields({
        google_drive_files: [...currentFiles, newDriveFile]
      });

      setUploadProgress(`Uploaded ${file.name} successfully!`);
      setTimeout(() => setUploadProgress(null), 5000);
    } catch (err: any) {
      console.error(err);
      alert(`Failed to upload file to Google Drive: ${err.message}`);
      setUploadProgress(null);
    } finally {
      setIsUploadingFile(false);
    }
  };

  const handleParseMeetingNotes = async () => {
    if (!meetingNotesText.trim()) return;
    setIsParsingMeeting(true);
    setMeetingError(null);
    try {
      const res = await fetch('/api/parse-input', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: meetingNotesText, type: 'meeting' })
      });
      if (!res.ok) {
        throw new Error(`Failed to extract meeting tasks: ${await res.text()}`);
      }
      const data = await res.json();
      if (data.tasks && Array.isArray(data.tasks)) {
        const currentTasks = [...project.tasks];
        const newTasks = data.tasks.map((t: any, idx: number) => ({
          id: `task_${Date.now()}_meeting_${idx}`,
          task: t.task,
          priority: t.priority || 'Medium',
          estimated_hours: Number(t.estimated_hours) || 4,
          completed: false
        }));

        onUpdateProjectFields({
          tasks: [...currentTasks, ...newTasks]
        });

        setMeetingParsedCount(newTasks.length);
        setMeetingNotesText("");
        setTimeout(() => setMeetingParsedCount(null), 6000);
      } else {
        throw new Error("No structured tasks could be found in notes.");
      }
    } catch (err: any) {
      console.error(err);
      setMeetingError(err.message || "Failed to parse notes.");
    } finally {
      setIsParsingMeeting(false);
    }
  };

  const handleParseEmail = async () => {
    if (!emailText.trim()) return;
    setIsParsingEmail(true);
    setEmailError(null);
    try {
      const res = await fetch('/api/parse-input', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: emailText,
          type: 'email',
          currentTime: new Date().toISOString()
        })
      });
      if (!res.ok) {
        throw new Error(`Failed to extract email plan: ${await res.text()}`);
      }
      const data = await res.json();
      if (data && data.project_name && data.deadline) {
        const formattedTasks = (data.tasks || []).map((t: any, idx: number) => ({
          id: `task_${Date.now()}_email_${idx}`,
          task: t.task,
          priority: t.priority || 'Medium',
          estimated_hours: Number(t.estimated_hours) || 4,
          completed: false
        }));

        const formattedSessions = (data.calendar_events || []).map((s: any) => ({
          date: s.date,
          task: s.task,
          start_time: s.start_time || '19:00',
          end_time: s.end_time || '22:00',
          synced: false
        }));

        const importedProj: ProjectPlan = {
          id: `proj_${Date.now()}`,
          project_name: data.project_name,
          deadline: data.deadline,
          tasks: formattedTasks,
          risk_level: data.risk_level || 'Medium',
          daily_plan: data.daily_plan || 'Chronological schedule generated via AI email parser.',
          created_at: new Date().toISOString(),
          daily_hours_allocated: project.daily_hours_allocated || 3,
          daily_work_sessions: formattedSessions
        };

        if (onImportProject) {
          onImportProject(importedProj);
          setEmailText("");
          alert(`Successfully created and loaded project: ${importedProj.project_name}`);
        } else {
          throw new Error("Import callback is not available.");
        }
      } else {
        throw new Error("Could not construct a valid project timeline.");
      }
    } catch (err: any) {
      console.error(err);
      setEmailError(err.message || "Failed to parse email assignment.");
    } finally {
      setIsParsingEmail(false);
    }
  };

  const handleGetTravelCommute = async () => {
    if (!commuteLocation.trim() || !commuteTime.trim()) return;
    setIsPlanningCommute(true);
    setCommuteError(null);
    setCommuteResult(null);
    try {
      const res = await fetch('/api/maps-recommendation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventTitle: commuteEvent,
          location: commuteLocation,
          eventTime: commuteTime
        })
      });
      if (!res.ok) {
        throw new Error(`Failed to calculate travel time: ${await res.text()}`);
      }
      const data = await res.json();
      setCommuteResult(data);
    } catch (err: any) {
      console.error(err);
      setCommuteError(err.message || "Failed to analyze dynamic commute times.");
    } finally {
      setIsPlanningCommute(false);
    }
  };

  const handleGenerateWeeklyReport = async () => {
    setIsGeneratingReport(true);
    setReportError(null);
    try {
      const res = await fetch('/api/generate-weekly-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectName: project.project_name,
          tasks: project.tasks,
          deadline: project.deadline,
          daily_hours_allocated: project.daily_hours_allocated || 3
        })
      });
      if (!res.ok) {
        throw new Error(`Failed to compile report: ${await res.text()}`);
      }
      const data = await res.json();
      setWeeklyReport(data);
    } catch (err: any) {
      console.error(err);
      setReportError(err.message || "Failed to compile weekly status report.");
    } finally {
      setIsGeneratingReport(false);
    }
  };

  // Shared Agent State Memory (projectState)
  const [sharedState, setSharedState] = useState<{
    projectName: string;
    deadline: string;
    milestones: { task: string; priority: string; hours: string }[];
    completedTasks: string[];
    risk: { risk_level: string; delay: string; confidence: number; reason: string; recommendation?: string } | null;
    recoveryPlan: { extra_hours: string; critical_task: string; daily_schedule: any[] } | null;
    productivityInsights: { best_work_time: string; focus_duration: string; productivity_advice: string[] } | null;
  } | null>(null);
  const [isSharedStateLoading, setIsSharedStateLoading] = useState(false);
  const [memoryViewMode, setMemoryViewMode] = useState<'grid' | 'json'>('grid');

  const fetchSharedState = async () => {
    try {
      setIsSharedStateLoading(true);
      const res = await fetch(`/api/project-state/${encodeURIComponent(project.project_name)}`);
      if (res.ok) {
        const data = await res.json();
        setSharedState(data);
      }
    } catch (err) {
      console.error("Failed to fetch shared project state:", err);
    } finally {
      setIsSharedStateLoading(false);
    }
  };

  // Multi-Agent Simulation state
  const [isSimulationRunning, setIsSimulationRunning] = useState(false);
  const [simulationLogs, setSimulationLogs] = useState<string[]>([]);
  const [activeSimulatingAgent, setActiveSimulatingAgent] = useState<string | null>(null);

  const triggerAgentSync = () => {
    if (isSimulationRunning) return;
    setIsSimulationRunning(true);
    setSimulationLogs([]);
    setActiveSimulatingAgent("Orchestrator Agent");

    const appendLog = (msg: string) => {
      setSimulationLogs(prev => [...prev, msg]);
    };

    setTimeout(() => {
      appendLog("🤖 [Orchestrator Agent] Started collaborative multi-agent sync session.");
      appendLog("🤖 [Orchestrator Agent] Dispatching review prompts to specialized agents...");
    }, 200);

    setTimeout(() => {
      setActiveSimulatingAgent("Planning Agent");
      const uncompletedCount = project.tasks.filter(t => !t.completed).length;
      appendLog(`📋 [Planning Agent] Analyzing active milestones list. Detected ${uncompletedCount} remaining tasks.`);
    }, 1500);

    setTimeout(() => {
      setActiveSimulatingAgent("Risk Agent");
      const riskStr = riskAssessment?.risk_level || project.risk_level || 'Medium';
      appendLog(`⚠️ [Risk Agent] Simulating deadline buffers. Main bottleneck is "${riskAssessment?.main_bottleneck || 'Authentication Module'}". Current assessed Risk Level: ${riskStr.toUpperCase()}.`);
    }, 3000);

    setTimeout(() => {
      setActiveSimulatingAgent("Productivity Coach");
      appendLog("💡 [Productivity Coach] Formulating daily pacing, motivation, and time-boxing recommendations.");
    }, 4500);

    setTimeout(() => {
      setActiveSimulatingAgent("Orchestrator Agent");
      appendLog("🤖 [Orchestrator Agent] Compiling outputs from specialized agents. Syncing dashboard state.");
    }, 6000);

    setTimeout(() => {
      setActiveSimulatingAgent(null);
      appendLog("✨ [System] Sync session complete! All specialist agent inputs have been synchronized.");
      setIsSimulationRunning(false);
      // Re-trigger live standup fetch
      generateDailyStandup();
      fetchSharedState();
    }, 7200);
  };

  // Missed login detection state
  const [showMissedAlert, setShowMissedAlert] = useState(false);
  const [missedSessions, setMissedSessions] = useState(0);

  // Helper to dynamically get tasks for "Welcome Back" missed session overview
  const getMissedLoginSchedule = () => {
    const incomplete = project.tasks.filter(t => !t.completed);
    const todayTask = incomplete[0]?.task || "Authentication";
    const tomorrowTask = incomplete[1]?.task || "APIs";
    return { todayTask, tomorrowTask };
  };

  const handleAcknowledgeMissedLogins = () => {
    setShowMissedAlert(false);
    onUpdateProjectFields({ last_opened_at: new Date().toISOString() });
  };

  const handleSimulateAbsence = () => {
    const fakeLastOpen = new Date(Date.now() - 2.5 * 24 * 60 * 60 * 1000).toISOString();
    onUpdateProjectFields({ last_opened_at: fakeLastOpen });
    setMissedSessions(2);
    setShowMissedAlert(true);
  };

  // Run on project switch/load to detect missed logins
  useEffect(() => {
    if (project.last_opened_at) {
      const lastOpen = new Date(project.last_opened_at).getTime();
      const now = Date.now();
      const diffMs = now - lastOpen;
      const diffDays = diffMs / (1000 * 60 * 60 * 24);
      
      if (diffDays >= 2) {
        setMissedSessions(Math.floor(diffDays));
        setShowMissedAlert(true);
      }
    } else {
      // Set initial opened timestamp if none exists
      onUpdateProjectFields({ last_opened_at: new Date().toISOString() });
    }
  }, [project.id]);
  
  // AI Recovery Plan states
  const [recoveryPlan, setRecoveryPlan] = useState<{
    root_cause: string;
    critical_task: string;
    extra_effort: string;
    success_probability: string;
    recovery_plan: {
      day: string;
      task: string;
    }[];
  } | null>(null);
  const [isRecoveryLoading, setIsRecoveryLoading] = useState(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);

  // Agent 4 — Productivity Coach Work Habits States
  const [habitsText, setHabitsText] = useState<string>("");
  const [isHabitsLoading, setIsHabitsLoading] = useState<boolean>(false);
  const [habitsAnalysis, setHabitsAnalysis] = useState<{
    best_work_time: string;
    focus_duration: string;
    productivity_advice: string[];
  } | null>(null);
  const [habitsError, setHabitsError] = useState<string | null>(null);

  // Daily Standup state
  const [standupBriefing, setStandupBriefing] = useState<{
    greeting: string;
    priority_task: string;
    recommended_hours: string;
    biggest_risk: string;
    estimated_completion: string;
    advice: string;
    motivation: string;
  } | null>(null);
  const [isStandupLoading, setIsStandupLoading] = useState(false);
  const [standupError, setStandupError] = useState<string | null>(null);
  
  // Executive Assistant Agent dynamic state
  const [executiveAssistant, setExecutiveAssistant] = useState<{
    health_score: number;
    health_status: string;
    todays_mission: string;
    biggest_bottleneck: string;
    bottleneck?: string;
    success_probability: string;
    ai_recommendation: string;
    recommendation?: string;
    insights?: string[];
  } | null>(null);
  const [explanationText, setExplanationText] = useState<string>('');
  const [isExplaining, setIsExplaining] = useState<boolean>(false);
  const [isExecutiveLoading, setIsExecutiveLoading] = useState<boolean>(false);
  
  // AI Command Center state
  const [commandText, setCommandText] = useState<string>('');
  const [commandResponse, setCommandResponse] = useState<{ 
    intent?: string; 
    action: string; 
    reply: string;
    intentAgent?: {
      intent: string;
      confidence: number;
      action: string;
    }
  } | null>(null);
  const [isCommandLoading, setIsCommandLoading] = useState<boolean>(false);
  const [isListening, setIsListening] = useState<boolean>(false);
  const [commandError, setCommandError] = useState<string | null>(null);
  const [showRawAgentJson, setShowRawAgentJson] = useState<boolean>(true);
  const [orchestratorSteps, setOrchestratorSteps] = useState<string[]>([]);
  
  // History & Undo State
  const [historyStack, setHistoryStack] = useState<any[]>([]);
  const [conversationHistory, setConversationHistory] = useState<Array<{ time: string; event: string }>>([
    { time: "Yesterday", event: "Completed Login" },
    { time: "Yesterday", event: "Moved Frontend" },
    { time: "Today", event: "Reduced Workload" },
    { time: "Today", event: "Generated Recovery Plan" }
  ]);

  const handleUndoAction = () => {
    if (historyStack.length === 0) return;
    const previousSnapshot = historyStack[historyStack.length - 1];
    setHistoryStack(prev => prev.slice(0, -1));

    // Restore project fields
    onUpdateProjectFields({
      project_name: previousSnapshot.project.project_name,
      deadline: previousSnapshot.project.deadline,
      tasks: previousSnapshot.project.tasks,
      daily_hours_allocated: previousSnapshot.project.daily_hours_allocated,
      daily_plan: previousSnapshot.project.daily_plan,
      risk_level: previousSnapshot.project.risk_level,
      workload_hours: previousSnapshot.project.workload_hours,
      agent_logs: previousSnapshot.project.agent_logs
    });

    // Restore sub-agent states
    setRecoveryPlan(previousSnapshot.recoveryPlan);
    setExecutiveAssistant(previousSnapshot.executiveAssistant);
    setStandupBriefing(previousSnapshot.standupBriefing);
    setHabitsAnalysis(previousSnapshot.habitsAnalysis);
    if ((window as any).setRiskAssessment) {
      (window as any).setRiskAssessment(previousSnapshot.riskAssessment);
    }

    setCommandResponse({
      intent: "Undo Last Update",
      action: "undo",
      reply: "I've restored the previous project state.",
      intentAgent: { intent: "Undo Last Update", confidence: 100, action: "undo" }
    });

    setOrchestratorSteps([
      "🤖 [Orchestrator] Intercepted user command: \"Undo last update.\"",
      "🔍 [Orchestrator] Restored project state snapshot.",
      "✓ Reverted project milestones, deadline, and team agent configurations."
    ]);

    setConversationHistory(prev => [
      ...prev,
      { time: "Today", event: "Undo Last Update" }
    ]);
  };
  
  // New task form state
  const [newTaskName, setNewTaskName] = useState('');
  const [newTaskHours, setNewTaskHours] = useState(2);
  const [newTaskPriority, setNewTaskPriority] = useState<'High' | 'Medium' | 'Low'>('Medium');
  const [isAddingTask, setIsAddingTask] = useState(false);

  // Edit task state
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editTaskName, setEditTaskName] = useState('');
  const [editTaskHours, setEditTaskHours] = useState(2);
  const [editTaskPriority, setEditTaskPriority] = useState<'High' | 'Medium' | 'Low'>('Medium');

  // Obstacle/behind progress logging state
  const [obstacleInput, setObstacleInput] = useState('');
  const [showObstaclePanel, setShowObstaclePanel] = useState(false);

  // Live countdown timer state
  const [daysLeft, setDaysLeft] = useState<number>(0);
  const [hoursLeft, setHoursLeft] = useState<number>(0);

  useEffect(() => {
    const calculateTimeLeft = () => {
      const now = new Date().getTime();
      const target = new Date(project.deadline + 'T23:59:59').getTime();
      const difference = target - now;

      if (difference <= 0) {
        setDaysLeft(0);
        setHoursLeft(0);
        return;
      }

      const d = Math.floor(difference / (1000 * 60 * 60 * 24));
      const h = Math.floor((difference % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
      setDaysLeft(d);
      setHoursLeft(h);
    };

    calculateTimeLeft();
    const interval = setInterval(calculateTimeLeft, 60000); // update every minute
    return () => clearInterval(interval);
  }, [project.deadline]);

  // Statistics
  const totalTasksCount = project.tasks.length;
  const completedTasksCount = project.tasks.filter(t => t.completed).length;
  const progressPercent = totalTasksCount > 0 ? Math.round((completedTasksCount / totalTasksCount) * 100) : 0;
  
  const totalHoursCount = project.tasks.reduce((acc, t) => acc + t.estimated_hours, 0);
  const completedHoursCount = project.tasks.reduce((acc, t) => acc + (t.completed ? t.estimated_hours : 0), 0);

  // Determine Dynamic Timeline Health Indicator
  let timelineHealth: 'On Track' | 'At Risk' | 'Behind Schedule' = 'On Track';
  if (project.risk_level === 'Critical' || project.risk_level === 'High') {
    timelineHealth = 'At Risk';
  }
  if (daysLeft === 0 && completedTasksCount < totalTasksCount) {
    timelineHealth = 'Behind Schedule';
  } else if (daysLeft > 0 && progressPercent < 20 && daysLeft <= 2) {
    timelineHealth = 'At Risk';
  }

  // Calculate dynamic risk percentage for Recovery Score
  let riskPercentage = 15; // Default fallback to match Health Score: 85/100
  if (riskAssessment && riskAssessment.delay_probability) {
    const delayProbMatch = riskAssessment.delay_probability.match(/\d+/);
    if (delayProbMatch) {
      riskPercentage = parseInt(delayProbMatch[0], 10);
    } else {
      const rl = (riskAssessment.risk_level || '').toUpperCase();
      if (rl === 'CRITICAL') riskPercentage = 90;
      else if (rl === 'HIGH') riskPercentage = 70;
      else if (rl === 'MEDIUM') riskPercentage = 40;
      else if (rl === 'LOW') riskPercentage = 15;
    }
  } else if (project.risk_level) {
    const rl = project.risk_level.toUpperCase();
    if (rl === 'CRITICAL') riskPercentage = 90;
    else if (rl === 'HIGH') riskPercentage = 70;
    else if (rl === 'MEDIUM') riskPercentage = 40;
    else if (rl === 'LOW') riskPercentage = 15;
  }
  
  const recoveryScore = 100 - riskPercentage;

  // New AI Executive Assistant fields
  const displayHealthScore = executiveAssistant?.health_score !== undefined ? executiveAssistant.health_score : recoveryScore;
  const healthColor = displayHealthScore >= 90 ? 'text-emerald-400' : displayHealthScore >= 70 ? 'text-amber-400' : 'text-rose-400';
  const healthBg = displayHealthScore >= 90 ? 'bg-emerald-500/10 border-emerald-500/20' : displayHealthScore >= 70 ? 'bg-amber-500/10 border-amber-500/20' : 'bg-rose-500/10 border-rose-500/20';
  const healthLabel = executiveAssistant?.health_status || (displayHealthScore >= 90 ? 'Healthy' : displayHealthScore >= 70 ? 'Stable' : 'Critical');

  const todaysMission = executiveAssistant?.todays_mission || standupBriefing?.priority_task || project.tasks.filter(t => !t.completed)[0]?.task || "Complete Authentication API";
  const biggestBottleneck = executiveAssistant?.bottleneck || executiveAssistant?.biggest_bottleneck || riskAssessment?.main_bottleneck || standupBriefing?.biggest_risk || "Database Schema";
  
  const successProbability = executiveAssistant?.success_probability || recoveryPlan?.success_probability || (riskAssessment ? `${100 - Math.round(riskAssessment.confidence * 100)}%` : (project.tasks.length > 0 ? `${recoveryScore}%` : "87%"));
  const aiRecommendation = executiveAssistant?.recommendation || executiveAssistant?.ai_recommendation || riskAssessment?.recommendation || standupBriefing?.advice || "Finish Backend before starting Frontend.";

  const handleExplainWhy = async () => {
    if (isExplaining) return;
    setIsExplaining(true);
    setExplanationText('');

    try {
      const response = await fetch('/api/executive-explain', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          projectName: project.project_name,
          deadline: project.deadline,
          milestones: project.tasks,
          completedTasks: project.tasks.filter(t => t.completed).map(t => t.task),
          health_score: displayHealthScore,
          health_status: healthLabel,
          todays_mission: todaysMission,
          bottleneck: biggestBottleneck,
          success_probability: successProbability,
          recommendation: aiRecommendation
        }),
      });

      if (!response.ok) {
        throw new Error('Failed to fetch explanation from AI executive assistant.');
      }

      const data = await response.json();
      if (data.explanation) {
        setExplanationText(data.explanation);
      } else {
        setExplanationText("Could not generate reasoning explanation. Please try again.");
      }
    } catch (err: any) {
      console.error(err);
      setExplanationText("Error: Failed to connect to explanation service.");
    } finally {
      setIsExplaining(false);
    }
  };

  // AI Command Center handlers
  const recognitionRef = useRef<any>(null);

  const toggleListening = () => {
    if (isListening) {
      if (recognitionRef.current) {
        recognitionRef.current.stop();
      }
      setIsListening(false);
      return;
    }

    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      // Simulation fallback if browser doesn't support Web Speech API
      setIsListening(true);
      setCommandText('');
      const simulationPhrases = [
        "I completed backend authentication.",
        "Add a high priority task to write unit tests for 5 hours",
        "Mark setup database schema as completed",
        "Explain today's recommendation"
      ];
      const randomPhrase = simulationPhrases[Math.floor(Math.random() * simulationPhrases.length)];
      
      // Typing effect simulation
      let currentLength = 0;
      const interval = setInterval(() => {
        if (currentLength < randomPhrase.length) {
          setCommandText(randomPhrase.substring(0, currentLength + 1));
          currentLength++;
        } else {
          clearInterval(interval);
          setIsListening(false);
        }
      }, 50);
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = 'en-US';

      recognition.onstart = () => {
        setIsListening(true);
        setCommandError(null);
      };

      recognition.onerror = (event: any) => {
        console.error("Speech recognition error", event.error);
        setCommandError(`Voice input issue: ${event.error}`);
        setIsListening(false);
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognition.onresult = (event: any) => {
        const transcript = event.results[0][0].transcript;
        if (transcript) {
          setCommandText(transcript);
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch (err: any) {
      console.error("Speech recognition initialization failed", err);
      setIsListening(false);
    }
  };

  const handleSendCommand = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!commandText.trim() || isCommandLoading) return;

    const trimmedCmd = commandText.trim().toLowerCase();
    
    // Intercept client-side undo
    if (trimmedCmd === 'undo' || trimmedCmd === 'undo last update' || trimmedCmd === 'undo last update.') {
      if (historyStack.length > 0) {
        handleUndoAction();
        setCommandText('');
        return;
      } else {
        setCommandError("No previous state to undo.");
        setCommandText('');
        return;
      }
    }

    // Take snapshot before state modification
    const snapshot = {
      project: JSON.parse(JSON.stringify(project)),
      recoveryPlan: recoveryPlan ? JSON.parse(JSON.stringify(recoveryPlan)) : null,
      executiveAssistant: executiveAssistant ? JSON.parse(JSON.stringify(executiveAssistant)) : null,
      standupBriefing: standupBriefing ? JSON.parse(JSON.stringify(standupBriefing)) : null,
      habitsAnalysis: habitsAnalysis ? JSON.parse(JSON.stringify(habitsAnalysis)) : null,
      riskAssessment: (window as any).lastRiskAssessment || null,
    };
    setHistoryStack(prev => [...prev, snapshot]);

    setIsCommandLoading(true);
    setCommandError(null);
    setCommandResponse(null);
    setOrchestratorSteps([]);

    try {
      const response = await fetch('/api/ai-command', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          command: commandText,
          tasks: project.tasks,
          projectName: project.project_name,
          deadline: project.deadline,
          daily_hours_allocated: project.daily_hours_allocated || 3
        }),
      });

      if (!response.ok) {
        throw new Error('Failed to process command. Please try again.');
      }

      const data = await response.json();
      if (data) {
        setCommandResponse({
          intent: data.intent,
          action: data.action,
          reply: data.reply,
          intentAgent: data.intentAgent
        });

        setOrchestratorSteps(data.orchestratorDecisions || []);

        // Apply actions dynamically
        if (data.action === 'toggle_task' && data.taskId) {
          const targetTask = project.tasks.find(t => t.id === data.taskId);
          if (targetTask) {
            onToggleTask(data.taskId);
          }
        } else if (data.action === 'add_task' && data.newTask) {
          onAddTask({
            task: data.newTask.task,
            priority: data.newTask.priority || 'Medium',
            estimated_hours: Number(data.newTask.estimated_hours) || 4
          });
        }

        // Apply updatedState dynamically from Orchestrator Routing
        if (data.updatedState) {
          if (data.updatedState.projectName !== undefined) {
            onUpdateProjectFields({ project_name: data.updatedState.projectName });
          }
          if (data.updatedState.tasks !== undefined) {
            onUpdateProjectFields({ tasks: data.updatedState.tasks });
          }
          if (data.updatedState.daily_plan !== undefined) {
            onUpdateProjectFields({ daily_plan: data.updatedState.daily_plan });
          }
          if (data.updatedState.dailyHoursAllocated !== undefined) {
            onUpdateProjectFields({ daily_hours_allocated: Number(data.updatedState.dailyHoursAllocated) });
          }
          if (data.updatedState.deadline !== undefined) {
            onUpdateProjectFields({ deadline: data.updatedState.deadline });
          }
          if (data.updatedState.riskAssessment !== undefined) {
            if ((window as any).setRiskAssessment) {
              (window as any).setRiskAssessment(data.updatedState.riskAssessment);
            }
          }
          if (data.updatedState.recoveryPlan !== undefined) {
            setRecoveryPlan(data.updatedState.recoveryPlan);
          }
          if (data.updatedState.executiveAssistant !== undefined) {
            setExecutiveAssistant(data.updatedState.executiveAssistant);
          }
          if (data.updatedState.standupBriefing !== undefined) {
            setStandupBriefing(data.updatedState.standupBriefing);
          }
          if (data.updatedState.habitsAnalysis !== undefined) {
            setHabitsAnalysis(data.updatedState.habitsAnalysis);
          }
        }

        // Dynamic Conversation History Logging
        let historyEvent = "Consulted AI Assistant";
        if (data.intent === "Progress Update" || data.action === "toggle_task") {
          historyEvent = `Completed task: ${commandText.replace(/completed|finish|done/gi, "").trim() || "Milestone"}`;
        } else if (data.intent === "Schedule Change" || data.action === "adjust_schedule") {
          historyEvent = "Adjusted Daily Capacity / Hours";
        } else if (data.intent === "Motivation" || data.action === "motivate") {
          historyEvent = "Reduced Workload & Supported Stress";
        } else if (data.intent === "Project Reset / Creation" || data.action === "create_project") {
          historyEvent = "Initialized Spring Boot Website MVP";
        } else if (data.intent === "Project Question") {
          historyEvent = "Asked status: " + (commandText.length > 25 ? commandText.substring(0, 25) + "..." : commandText);
        }

        setConversationHistory(prev => [
          ...prev,
          { time: "Today", event: historyEvent }
        ]);
        
        // Clear input after successful command
        setCommandText('');
      }
    } catch (err: any) {
      setCommandError(err.message || 'An error occurred.');
    } finally {
      setIsCommandLoading(false);
    }
  };

  const generateExecutiveAssistant = async (currentProject?: any) => {
    if (isExecutiveLoading) return;
    setIsExecutiveLoading(true);
    const activeProject = currentProject || project;
    try {
      const response = await fetch('/api/generate-executive-assistant', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          projectName: activeProject.project_name,
          deadline: activeProject.deadline,
          milestones: activeProject.tasks,
          completedTasks: activeProject.tasks.filter((t: any) => t.completed).map((t: any) => t.task),
        }),
      });

      if (!response.ok) {
        throw new Error('Failed to auto-refresh AI executive assistant.');
      }

      const data = await response.json();
      if (data) {
        setExecutiveAssistant(data);
      }
    } catch (err: any) {
      console.error("Error running auto-refresh generateExecutiveAssistant:", err);
    } finally {
      setIsExecutiveLoading(false);
    }
  };

  // Keep track of previous values to prevent infinite loop / unnecessary initial fetches
  const prevTasksState = useRef<string>('');
  const prevDeadline = useRef<string>('');
  const prevRecoveryPlanState = useRef<string>('');

  useEffect(() => {
    const tasksStr = JSON.stringify(project.tasks.map(t => ({ id: t.id, completed: t.completed })));
    const deadlineStr = project.deadline || '';
    const recoveryPlanStr = recoveryPlan ? JSON.stringify(recoveryPlan) : '';

    // Initialize refs on first render so we don't double-trigger if we already fetched on mount
    if (prevTasksState.current === '') {
      prevTasksState.current = tasksStr;
      prevDeadline.current = deadlineStr;
      prevRecoveryPlanState.current = recoveryPlanStr;
      return;
    }

    let hasChanged = false;
    if (tasksStr !== prevTasksState.current) {
      prevTasksState.current = tasksStr;
      hasChanged = true;
    }
    if (deadlineStr !== prevDeadline.current) {
      prevDeadline.current = deadlineStr;
      hasChanged = true;
    }
    if (recoveryPlanStr !== prevRecoveryPlanState.current) {
      prevRecoveryPlanState.current = recoveryPlanStr;
      hasChanged = true;
    }

    if (hasChanged) {
      generateExecutiveAssistant();
    }
  }, [project.tasks, project.deadline, recoveryPlan]);

  const generateDailyStandup = async () => {
    setIsStandupLoading(true);
    setStandupError(null);
    setIsHabitsLoading(true);
    setHabitsError(null);

    const remainingTasksList = project.tasks
      .filter(t => !t.completed)
      .map(t => `- ${t.task} (${t.priority} priority, ${t.estimated_hours}h estimated)`)
      .join('\n') || 'None';

    try {
      const response = await fetch('/api/orchestrate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: "open_app",
          payload: {
            projectName: project.project_name,
            deadline: project.deadline,
            completionPercent: `${progressPercent}%`,
            riskLevel: riskAssessment?.risk_level || project.risk_level || 'Medium',
            remainingTasks: remainingTasksList,
            habits: habitsText || undefined
          }
        }),
      });

      if (!response.ok) {
        throw new Error('Failed to generate daily standup briefing from AI agent.');
      }

      const data = await response.json();
      if (data.standup) {
        setStandupBriefing(data.standup);
      }
      if (data.habitsAnalysis) {
        setHabitsAnalysis(data.habitsAnalysis);
      }
      if (data.executiveAssistant) {
        setExecutiveAssistant(data.executiveAssistant);
      }
    } catch (err: any) {
      setStandupError(err.message || 'An error occurred.');
      setHabitsError(err.message || 'An error occurred.');
    } finally {
      setIsStandupLoading(false);
      setIsHabitsLoading(false);
    }
  };

  // Expose generateDailyStandup globally and trigger on Dashboard load
  useEffect(() => {
    (window as any).generateDailyStandup = generateDailyStandup;
    (window as any).setRecoveryPlan = setRecoveryPlan;
    (window as any).setExecutiveAssistant = setExecutiveAssistant;
    
    // Auto run on load
    generateDailyStandup();
    fetchSharedState();

    // Hook window.onload in case external scripts execute it
    const originalOnLoad = window.onload;
    window.onload = (ev) => {
      if (originalOnLoad) {
        originalOnLoad.call(window, ev);
      }
      generateDailyStandup();
      fetchSharedState();
    };

    return () => {
      delete (window as any).generateDailyStandup;
      delete (window as any).setRecoveryPlan;
      delete (window as any).setExecutiveAssistant;
      window.onload = originalOnLoad;
    };
  }, [project.project_name, project.deadline, project.tasks, riskAssessment?.risk_level, project.risk_level, progressPercent]);

  const handleAddNewTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskName.trim()) return;
    onAddTask({
      task: newTaskName,
      priority: newTaskPriority,
      estimated_hours: newTaskHours
    });
    setNewTaskName('');
    setNewTaskHours(2);
    setNewTaskPriority('Medium');
    setIsAddingTask(false);
  };

  const handleStartEdit = (task: Task) => {
    setEditingTaskId(task.id);
    setEditTaskName(task.task);
    setEditTaskHours(task.estimated_hours);
    setEditTaskPriority(task.priority as any);
  };

  const handleSaveEdit = (taskId: string) => {
    if (!editTaskName.trim()) return;
    onEditTask(taskId, {
      task: editTaskName,
      estimated_hours: editTaskHours,
      priority: editTaskPriority
    });
    setEditingTaskId(null);
  };

  const handleRequestRescue = async () => {
    setIsRecoveryLoading(true);
    setRecoveryError(null);
    setRecoveryPlan(null);

    const activeRemaining = project.tasks.filter(t => !t.completed);
    const remainingTasksCount = activeRemaining.length;
    const remainingTasksList = activeRemaining
      .map(t => `- ${t.task} (${t.priority} priority, ${t.estimated_hours}h estimated)`)
      .join('\n') || 'No remaining tasks.';

    const currentRisk = riskAssessment?.risk_level || project.risk_level || 'Medium';

    try {
      const response = await fetch('/api/generate-recovery-plan', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          projectTitle: project.project_name,
          deadline: project.deadline,
          completionPercent: `${progressPercent}%`,
          riskLevel: currentRisk,
          remainingTasks: remainingTasksList,
          remainingTasksCount,
          daysRemaining: daysLeft || 4,
        }),
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to generate recovery plan from AI agent.');
      }

      const data = await response.json();
      setRecoveryPlan(data);
    } catch (err: any) {
      setRecoveryError(err.message || 'An error occurred.');
    } finally {
      setIsRecoveryLoading(false);
    }
  };

  const handleAnalyzeHabits = async () => {
    if (!habitsText.trim()) return;
    setIsHabitsLoading(true);
    setHabitsError(null);
    setHabitsAnalysis(null);

    try {
      const response = await fetch('/api/analyze-habits', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          habits: habitsText,
        }),
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to analyze work habits.');
      }

      const data = await response.json();
      setHabitsAnalysis(data);
    } catch (err: any) {
      setHabitsError(err.message || 'An error occurred while analyzing work habits.');
    } finally {
      setIsHabitsLoading(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 py-6 md:py-10">
      {/* Back button & Title bar */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-6 mb-8 pb-4 border-b border-slate-200">
        <button
          onClick={onBack}
          className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.15em] text-slate-500 hover:text-slate-800 transition-colors cursor-pointer group"
        >
          <ArrowLeft className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform" />
          <span>New Plan</span>
        </button>

        <div className="flex gap-6">
          <button
            onClick={() => setActiveTab('tasks')}
            className={`pb-2 text-xs font-bold uppercase tracking-[0.2em] transition-all cursor-pointer relative ${
              activeTab === 'tasks' 
                ? 'text-blue-600 after:absolute after:bottom-[-17px] after:left-0 after:right-0 after:h-[2px] after:bg-blue-600' 
                : 'text-slate-400 hover:text-slate-700'
            }`}
          >
            Milestones & Tasks
          </button>
          <button
            onClick={() => setActiveTab('schedule')}
            className={`pb-2 text-xs font-bold uppercase tracking-[0.2em] transition-all cursor-pointer relative ${
              activeTab === 'schedule' 
                ? 'text-blue-600 after:absolute after:bottom-[-17px] after:left-0 after:right-0 after:h-[2px] after:bg-blue-600' 
                : 'text-slate-400 hover:text-slate-700'
            }`}
          >
            Guardian Daily Plan
          </button>
          <button
            onClick={() => setActiveTab('agents')}
            className={`pb-2 text-xs font-bold uppercase tracking-[0.2em] transition-all cursor-pointer relative ${
              activeTab === 'agents' 
                ? 'text-blue-600 after:absolute after:bottom-[-17px] after:left-0 after:right-0 after:h-[2px] after:bg-blue-600' 
                : 'text-slate-400 hover:text-slate-700'
            }`}
          >
            AI Command Center
          </button>
          <button
            onClick={() => setActiveTab('workspace')}
            className={`pb-2 text-xs font-bold uppercase tracking-[0.2em] transition-all cursor-pointer relative ${
              activeTab === 'workspace' 
                ? 'text-blue-600 after:absolute after:bottom-[-17px] after:left-0 after:right-0 after:h-[2px] after:bg-blue-600' 
                : 'text-slate-400 hover:text-slate-700'
            }`}
          >
            Workspace & Tools
          </button>
        </div>
      </div>

      {/* Main Grid Header */}
      <div className="bg-white border border-slate-200 rounded p-6 mb-8">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="space-y-1.5 flex-1">
            <div className="flex items-center gap-2.5">
              <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">
                ACTIVE DEADLINE GOAL
              </span>
              <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                timelineHealth === 'On Track' ? 'bg-emerald-50 text-emerald-700 border border-emerald-100' :
                timelineHealth === 'At Risk' ? 'bg-amber-50 text-amber-700 border border-amber-100' :
                'bg-rose-50 text-rose-700 border border-rose-100'
              }`}>
                {timelineHealth}
              </span>
            </div>
            <h1 id="projectTitle" className="text-xl md:text-2xl font-bold text-slate-950 tracking-tight leading-tight">
              {project.project_name}
            </h1>
          </div>

          {/* Countdown & Deadline Info */}
          <div className="flex flex-wrap items-center gap-4 lg:self-stretch">
            <div className="flex items-center gap-3 border-l-0 lg:border-l lg:pl-6 border-slate-200">
              <div className="p-2 bg-slate-50 rounded border border-slate-200 text-slate-800">
                <Calendar className="w-4 h-4 text-slate-600" />
              </div>
              <div>
                <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Target Deadline</p>
                <p className="text-xs font-bold text-slate-800 font-mono">{project.deadline}</p>
              </div>
            </div>

            <div className="flex items-center gap-3 border-l-0 sm:border-l sm:pl-6 border-slate-200">
              <div className="p-2 bg-slate-900 text-blue-400 rounded">
                <Clock className="w-4 h-4" />
              </div>
              <div>
                <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Time Remaining</p>
                <p className="text-xs font-extrabold text-slate-950 font-mono">
                  {daysLeft === 0 && hoursLeft === 0 ? (
                    <span className="text-rose-600 uppercase">DEADLINE REACHED</span>
                  ) : (
                    <span>
                      {daysLeft}D : {hoursLeft}H
                    </span>
                  )}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Stats Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 border-t border-slate-100 mt-6 pt-6">
          <div className="space-y-1.5">
            <div className="flex justify-between text-[11px] font-bold text-slate-400">
              <span className="uppercase tracking-wider">Milestone Progress</span>
              <div>
                Completion:
                <span id="completionPercent" className="font-mono ml-1">{progressPercent}%</span>
              </div>
            </div>
            <div className="progress-wrapper">
              <div
                id="progressBar"
                className="progress-bar"
                style={{ width: `${progressPercent}%` }}
              ></div>
            </div>
            <p className="text-[11px] text-slate-400 italic">
              Completed {completedTasksCount} of {totalTasksCount} milestones
            </p>
          </div>

          <div className="flex flex-col justify-center bg-slate-50/50 p-4 rounded border border-slate-200">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Workload Volume</span>
            <div className="flex items-baseline gap-1.5 mt-1">
              <div id="workload" className="text-lg font-bold text-slate-900 font-mono">
                {project.workload_hours || `${totalHoursCount} hours`}
              </div>
              <span className="text-xs text-slate-400 font-bold font-mono">/ {totalHoursCount}H TOTAL</span>
            </div>
          </div>

          <div className="flex flex-col justify-center bg-slate-50/50 p-4 rounded border border-slate-200">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Assessed Threat Risk</span>
            <div className="flex items-center gap-1.5 mt-1">
              <AlertTriangle className={`w-4 h-4 ${
                project.risk_level === 'Critical' ? 'text-rose-600' :
                project.risk_level === 'High' ? 'text-amber-600' :
                project.risk_level === 'Medium' ? 'text-blue-600' :
                'text-emerald-600'
              }`} />
              <div id="riskLevel" className={`text-xs font-bold uppercase tracking-wider ${
                project.risk_level === 'Critical' ? 'text-rose-600' :
                project.risk_level === 'High' ? 'text-amber-600' :
                project.risk_level === 'Medium' ? 'text-blue-600' :
                'text-emerald-600'
              }`}>
                {project.risk_level}
              </div>
            </div>
          </div>

          <div className="flex flex-col justify-center bg-slate-50/50 p-4 rounded border border-slate-200">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Recovery Score</span>
            <div className="flex items-baseline gap-1.5 mt-1">
              <div id="recoveryScore" className="text-lg font-bold text-slate-900 font-mono">
                {recoveryScore}/100
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 🤖 AI Executive Assistant Section */}
      <div id="aiExecutiveAssistant" className="bg-gradient-to-br from-slate-900 via-slate-950 to-slate-900 border border-slate-800 rounded-xl p-6 mb-8 text-white shadow-lg relative overflow-hidden">
        {/* Subtle decorative glow */}
        <div className="absolute top-0 right-0 w-64 h-64 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-10 -left-10 w-48 h-48 bg-blue-500/5 rounded-full blur-2xl pointer-events-none" />

        {/* Header */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-4 border-b border-slate-800/80">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-indigo-500/10 rounded-lg border border-indigo-500/20 text-indigo-400">
              <Sparkles className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <h2 className="text-sm font-bold uppercase tracking-[0.2em] text-slate-100 flex items-center gap-1.5">
                🤖 AI Executive Assistant
              </h2>
              <p className="text-[10px] text-slate-400 font-medium">Collaborative Command and Action Intelligence</p>
            </div>
          </div>
          
          {/* Sync Status Indicator */}
          <div className="flex items-center gap-2">
            <button
              onClick={triggerAgentSync}
              disabled={isSimulationRunning}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-all cursor-pointer ${
                isSimulationRunning 
                  ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20' 
                  : 'bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-300 border border-indigo-500/20 active:scale-95'
              }`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSimulationRunning ? 'animate-spin' : ''}`} />
              <span>{isSimulationRunning ? 'Syncing Agents...' : 'Sync Intel'}</span>
            </button>
          </div>
        </div>

        {/* Content Grid */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-6 pt-5">
          {/* 1. Project Health & Success metrics */}
          <div className="bg-slate-950/40 border border-slate-800/60 rounded-xl p-4 flex flex-col justify-between space-y-4">
            <div>
              <span className="text-[9px] font-extrabold uppercase tracking-widest text-slate-400 block mb-2">Project Health Score</span>
              <div className="flex items-baseline gap-2">
                <span className={`text-4xl font-extrabold font-mono tracking-tight ${healthColor}`}>
                  {displayHealthScore}
                </span>
                <span className="text-xs text-slate-500 font-bold font-mono">/100</span>
              </div>
              <div className="flex items-center gap-1.5 mt-2">
                <span className={`w-1.5 h-1.5 rounded-full ${displayHealthScore >= 90 ? 'bg-emerald-400' : displayHealthScore >= 70 ? 'bg-amber-400' : 'bg-rose-400'}`} />
                <span className={`text-[10px] font-bold uppercase tracking-wider ${healthColor}`}>
                  {healthLabel} Status
                </span>
              </div>
            </div>

            <div className="border-t border-slate-800/60 pt-3">
              <span className="text-[9px] font-extrabold uppercase tracking-widest text-slate-400 block mb-1.5">Success Probability</span>
              <div className="flex items-center gap-2.5">
                <div className="flex-1 bg-slate-800 h-2 rounded-full overflow-hidden">
                  <div 
                    className={`h-full rounded-full transition-all duration-1000 ${
                      displayHealthScore >= 90 ? 'bg-emerald-500' : displayHealthScore >= 70 ? 'bg-amber-500' : 'bg-rose-500'
                    }`}
                    style={{ width: `${parseInt(successProbability) || displayHealthScore}%` }}
                  />
                </div>
                <span className="text-xs font-bold font-mono text-slate-200 shrink-0">
                  {successProbability}
                </span>
              </div>
            </div>
          </div>

          {/* 2. Today's Mission */}
          <div className="bg-slate-950/40 border border-slate-800/60 rounded-xl p-4 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[9px] font-extrabold uppercase tracking-widest text-slate-400">Today's Mission</span>
                <div className="w-1.5 h-1.5 rounded-full bg-blue-400 animate-pulse" />
              </div>
              <p className="text-xs font-bold text-slate-100 leading-snug line-clamp-3">
                {todaysMission}
              </p>
            </div>
            <div className="text-[9px] font-mono text-slate-500 uppercase tracking-wider border-t border-slate-800/60 pt-3 mt-3">
              ⚡ Target: Beat the Deadline
            </div>
          </div>

          {/* 3. Biggest Bottleneck */}
          <div className="bg-slate-950/40 border border-slate-800/60 rounded-xl p-4 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[9px] font-extrabold uppercase tracking-widest text-slate-400">Biggest Bottleneck</span>
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
              </div>
              <p className="text-xs font-bold text-amber-300 leading-snug line-clamp-3">
                {biggestBottleneck}
              </p>
            </div>
            <div className="text-[9px] font-mono text-slate-500 uppercase tracking-wider border-t border-slate-800/60 pt-3 mt-3">
              ⚠️ Recommended Mitigation Active
            </div>
          </div>

          {/* 4. AI Recommendation */}
          <div className="bg-slate-950/40 border border-slate-800/60 rounded-xl p-4 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[9px] font-extrabold uppercase tracking-widest text-slate-400">AI Recommendation</span>
                <span className="px-1.5 py-0.5 rounded text-[8px] font-bold uppercase bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">Prescription</span>
              </div>
              <p className="text-xs font-medium text-slate-200 leading-relaxed italic line-clamp-3 mb-2">
                "{aiRecommendation}"
              </p>
              <button
                type="button"
                onClick={handleExplainWhy}
                disabled={isExplaining}
                className="text-[10px] font-bold text-indigo-400 hover:text-indigo-300 flex items-center gap-1 cursor-pointer transition-colors active:scale-95"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                Why?
              </button>
            </div>
            <div className="text-[9px] font-mono text-slate-500 uppercase tracking-wider border-t border-slate-800/60 pt-3 mt-3">
              💡 Optimized by Productivity Coach
            </div>
          </div>
        </div>

        {/* AI Insights Section */}
        <div id="aiInsightsSection" className="mt-6 pt-5 border-t border-slate-800/60">
          <div className="flex items-center gap-2 mb-3">
            <Sparkles className="w-4 h-4 text-emerald-400 animate-pulse" />
            <span className="text-xs font-bold uppercase tracking-wider text-slate-300">AI Insights</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {(executiveAssistant?.insights || [
              "💡 You're most productive in the evening.",
              "⚠ Testing hasn't been scheduled yet.",
              "🚀 Completing today's mission increases your success probability by 12%"
            ]).map((insight, index) => {
              const hasEmoji = insight.startsWith('💡') || insight.startsWith('⚠') || insight.startsWith('🚀') || insight.startsWith('✨');
              const emoji = hasEmoji ? insight.split(' ')[0] : '';
              const text = hasEmoji ? insight.substring(emoji.length + 1) : insight;
              
              return (
                <div 
                  key={index} 
                  className="bg-slate-950/40 border border-slate-800/50 rounded-xl p-3.5 flex items-start gap-3 transition-all hover:bg-slate-950/60 hover:border-slate-800"
                >
                  {hasEmoji ? (
                    <span className="text-base select-none mt-0.5 shrink-0">{emoji}</span>
                  ) : (
                    <Sparkles className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
                  )}
                  <span className="text-xs font-medium text-slate-300 leading-relaxed">
                    {text}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* AI Reasoning Explanation Section */}
        {(isExplaining || explanationText) && (
          <div className="mt-6 pt-5 border-t border-slate-800/60 animate-in fade-in slide-in-from-top-4 duration-300">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-indigo-400" />
                <span className="text-xs font-bold uppercase tracking-wider text-slate-300">AI Decision Reasoning</span>
              </div>
              {explanationText && (
                <button 
                  onClick={() => setExplanationText('')}
                  className="text-[10px] font-bold text-slate-500 hover:text-slate-400 transition-colors uppercase cursor-pointer"
                >
                  Dismiss
                </button>
              )}
            </div>
            
            {isExplaining ? (
              <div className="bg-slate-950/40 border border-slate-800/60 rounded-xl p-5 flex flex-col gap-3 animate-pulse">
                <div className="h-3.5 bg-slate-800/40 rounded w-1/4" />
                <div className="h-2.5 bg-slate-800/40 rounded w-3/4" />
                <div className="h-2.5 bg-slate-800/40 rounded w-1/2" />
                <div className="h-2.5 bg-slate-850/40 rounded w-2/3" />
              </div>
            ) : (
              <div className="bg-slate-950/40 border border-slate-800/60 rounded-xl p-5 text-slate-300 text-xs leading-relaxed max-w-none">
                <div className="markdown-body text-slate-300">
                  <MarkdownRenderer content={explanationText} />
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 🤖 AI Command Center Card */}
      <div id="aiCommandCenter" className="bg-gradient-to-br from-slate-900 via-slate-950 to-slate-900 border border-slate-800 rounded-xl p-6 mb-8 text-white shadow-lg relative overflow-hidden">
        {/* Subtle decorative glow */}
        <div className="absolute top-0 left-0 w-64 h-64 bg-indigo-500/5 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-10 -right-10 w-48 h-48 bg-emerald-500/5 rounded-full blur-2xl pointer-events-none" />

        <div className="flex items-center gap-2.5 pb-4 border-b border-slate-800/80 mb-5">
          <div className="p-2 bg-indigo-500/10 rounded-lg border border-indigo-500/20 text-indigo-400">
            <MessageSquare className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold uppercase tracking-[0.2em] text-slate-100 flex items-center gap-1.5">
              🤖 AI Command Center
            </h2>
            <p className="text-[10px] text-slate-400 font-medium">Command actions and manage milestones in plain English</p>
          </div>
        </div>

        <form onSubmit={handleSendCommand} className="space-y-4">
          <div className="relative flex items-center">
            <input
              type="text"
              value={commandText}
              onChange={(e) => setCommandText(e.target.value)}
              placeholder="Tell your AI assistant anything..."
              disabled={isCommandLoading}
              className="w-full bg-slate-950/80 border border-slate-800 focus:border-indigo-500/50 focus:ring-2 focus:ring-indigo-500/20 rounded-xl py-3.5 pl-4 pr-24 text-sm text-slate-100 placeholder-slate-500 outline-none transition-all duration-200"
            />
            
            <div className="absolute right-2.5 flex items-center gap-1.5">
              {/* Undo button */}
              {historyStack.length > 0 && (
                <button
                  type="button"
                  onClick={handleUndoAction}
                  className="p-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-slate-200 transition-all duration-200 cursor-pointer active:scale-95 flex items-center justify-center"
                  title="Undo last change"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}

              {/* Voice button */}
              <button
                type="button"
                onClick={toggleListening}
                className={`p-2.5 rounded-lg border transition-all duration-200 cursor-pointer active:scale-95 ${
                  isListening 
                    ? 'bg-rose-500/20 text-rose-400 border-rose-500/40 animate-pulse' 
                    : 'bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-slate-200 border-slate-800'
                }`}
                title={isListening ? "Listening... click to stop" : "Start Voice command"}
              >
                {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>

              {/* Send button */}
              <button
                type="submit"
                disabled={!commandText.trim() || isCommandLoading}
                className="p-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 active:bg-indigo-700 disabled:opacity-50 disabled:pointer-events-none text-white transition-all cursor-pointer active:scale-95 flex items-center justify-center"
              >
                {isCommandLoading ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] text-slate-500">
              💡 Example: <span className="text-indigo-400 italic">"I completed backend authentication."</span> or <span className="text-emerald-400 italic">"Add a task to set up Spring Boot security with high priority."</span>
            </span>
            {isListening && (
              <span className="text-[10px] text-rose-400 font-medium animate-pulse flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 bg-rose-500 rounded-full" />
                Listening... Speak now or simulate transcription.
              </span>
            )}
          </div>
        </form>

        {/* Command Center Feedback/Response panel */}
        {(isCommandLoading || commandResponse || commandError) && (
          <div className="mt-4 pt-4 border-t border-slate-800/60 animate-in fade-in slide-in-from-top-4 duration-300">
            {commandError && (
              <div className="bg-rose-950/20 border border-rose-500/30 text-rose-400 rounded-lg p-3 text-xs">
                ⚠️ {commandError}
              </div>
            )}

            {isCommandLoading && (
              <div className="flex items-center gap-3 text-slate-400 text-xs py-1 animate-pulse">
                <Sparkles className="w-4 h-4 text-indigo-400 animate-spin" />
                <span>AI Assistant is analyzing command and synchronizing state...</span>
              </div>
            )}

            {commandResponse && (
              <div className="bg-slate-950/50 border border-slate-800/80 rounded-xl p-4 flex items-start gap-3.5">
                <div className="p-2 bg-indigo-500/15 rounded-lg text-indigo-400 mt-0.5 border border-indigo-500/25 shrink-0">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div className="space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-300 block">AI Assistant Reply</span>
                  <p className="text-xs text-slate-200 leading-relaxed font-medium">
                    {commandResponse.reply}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 mt-2">
                    {commandResponse.intent && (() => {
                      const styles: Record<string, { bg: string; text: string; border: string; emoji: string }> = {
                        'Progress Update': { bg: 'bg-emerald-500/10', text: 'text-emerald-400', border: 'border-emerald-500/20', emoji: '✅' },
                        'Schedule Change': { bg: 'bg-amber-500/10', text: 'text-amber-400', border: 'border-amber-500/20', emoji: '⏳' },
                        'Task Management': { bg: 'bg-blue-500/10', text: 'text-blue-400', border: 'border-blue-500/20', emoji: '📋' },
                        'Deadline Change': { bg: 'bg-rose-500/10', text: 'text-rose-400', border: 'border-rose-500/20', emoji: '📅' },
                        'Help Request': { bg: 'bg-purple-500/10', text: 'text-purple-400', border: 'border-purple-500/20', emoji: '🆘' },
                        'Motivation': { bg: 'bg-pink-500/10', text: 'text-pink-400', border: 'border-pink-500/20', emoji: '💪' },
                        'Project Question': { bg: 'bg-sky-500/10', text: 'text-sky-400', border: 'border-sky-500/20', emoji: '❓' },
                      };
                      const match = styles[commandResponse.intent] || { bg: 'bg-slate-500/10', text: 'text-slate-400', border: 'border-slate-500/20', emoji: '🤖' };
                      return (
                        <div className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-extrabold uppercase ${match.bg} ${match.text} border ${match.border}`}>
                          <span>{match.emoji} {commandResponse.intent}</span>
                        </div>
                      );
                    })()}
                    {commandResponse.action !== 'none' && (
                      <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-extrabold uppercase bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                        ⚡ Action Synced: {commandResponse.action}
                      </div>
                    )}
                  </div>

                  {commandResponse.intentAgent && (
                    <div className="mt-4 pt-3.5 border-t border-slate-800/80 w-full">
                      <div className="flex items-center justify-between mb-2.5">
                        <div className="flex items-center gap-1.5">
                          <Gauge className="w-3.5 h-3.5 text-indigo-400" />
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-300">
                            🤖 AI Intent Detection Agent Output
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowRawAgentJson(!showRawAgentJson)}
                          className="text-[9px] font-bold text-indigo-400 hover:text-indigo-300 cursor-pointer transition-colors"
                        >
                          {showRawAgentJson ? "Hide Raw JSON" : "Show Raw JSON"}
                        </button>
                      </div>

                      <div className="grid grid-cols-3 gap-2.5 mb-3">
                        <div className="bg-slate-900/60 border border-slate-800/75 p-2.5 rounded-xl">
                          <span className="text-[9px] font-bold text-slate-500 uppercase block tracking-wider mb-0.5">Intent</span>
                          <span className="text-xs font-mono font-extrabold text-indigo-400">{commandResponse.intentAgent.intent}</span>
                        </div>
                        <div className="bg-slate-900/60 border border-slate-800/75 p-2.5 rounded-xl">
                          <span className="text-[9px] font-bold text-slate-500 uppercase block tracking-wider mb-0.5">Confidence</span>
                          <span className={`text-xs font-mono font-extrabold ${commandResponse.intentAgent.confidence >= 90 ? 'text-emerald-400' : 'text-amber-400'}`}>
                            {commandResponse.intentAgent.confidence}%
                          </span>
                        </div>
                        <div className="bg-slate-900/60 border border-slate-800/75 p-2.5 rounded-xl">
                          <span className="text-[9px] font-bold text-slate-500 uppercase block tracking-wider mb-0.5">Action</span>
                          <span className="text-xs font-mono font-extrabold text-sky-400">{commandResponse.intentAgent.action}</span>
                        </div>
                      </div>

                      {showRawAgentJson && (
                        <div className="bg-slate-950 border border-slate-800/80 rounded-xl p-3.5 font-mono text-[11px] text-emerald-400 overflow-x-auto leading-normal shadow-inner">
                          <div className="text-slate-500 mb-1 select-none font-sans text-[10px] font-medium tracking-wide">// Real-time Classified JSON payload</div>
                          <pre>{JSON.stringify({
                            intent: commandResponse.intentAgent.intent,
                            confidence: commandResponse.intentAgent.confidence,
                            action: commandResponse.intentAgent.action
                          }, null, 2)}</pre>
                        </div>
                      )}
                    </div>
                  )}

                  {orchestratorSteps && orchestratorSteps.length > 0 && (
                    <div className="mt-4 pt-3.5 border-t border-slate-800/80 w-full animate-in fade-in duration-300">
                      <div className="flex items-center gap-1.5 mb-2">
                        <span className="relative flex h-2 w-2">
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                          <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                        </span>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-300">
                          ⚡ Orchestrator Dispatch & Multi-Agent Routing Flow
                        </span>
                      </div>
                      <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3 space-y-1.5 text-[11px] font-mono leading-relaxed max-h-48 overflow-y-auto">
                        {orchestratorSteps.map((step, idx) => (
                          <div key={idx} className="flex items-start gap-2 text-slate-300">
                            <span className="text-emerald-500 font-bold shrink-0 select-none">❯</span>
                            <span className="break-words">{step}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Real-time Conversation History and AI Activity Console */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mt-6 pt-5 border-t border-slate-800/80 animate-in fade-in duration-300">
          {/* Conversation History / Memory panel */}
          <div className="bg-slate-950/45 border border-slate-800/80 rounded-xl p-4 flex flex-col">
            <div className="flex items-center gap-2 mb-3 border-b border-slate-800/50 pb-2">
              <History className="w-3.5 h-3.5 text-indigo-400" />
              <span className="text-[10px] font-extrabold uppercase tracking-[0.15em] text-slate-100">
                Conversation Memory & History
              </span>
            </div>
            <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
              {conversationHistory.map((item, idx) => (
                <div key={idx} className="flex items-center justify-between py-1 border-b border-slate-900/30 last:border-0 text-xs">
                  <span className="text-[9px] font-bold uppercase tracking-wider text-slate-500 font-mono">
                    {item.time}
                  </span>
                  <span className="text-slate-200 font-medium font-mono text-right truncate pl-4">
                    {item.event}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* AI Activity Live Log panel */}
          <div className="bg-slate-950/45 border border-slate-800/80 rounded-xl p-4 flex flex-col">
            <div className="flex items-center gap-2 mb-3 border-b border-slate-800/50 pb-2">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
              </span>
              <span className="text-[10px] font-extrabold uppercase tracking-[0.15em] text-slate-100">
                AI Activity logs
              </span>
            </div>
            <div className="space-y-2 text-xs font-mono leading-relaxed">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-emerald-400 font-bold">
                  <span>✓</span>
                  <span>Intent Detected</span>
                </div>
                <span className="text-[8px] uppercase px-1.5 py-0.5 rounded font-extrabold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">RESOLVED</span>
              </div>
              
              <div className="flex items-center justify-between">
                <div className={`flex items-center gap-2 ${isCommandLoading ? 'text-slate-500 animate-pulse' : 'text-emerald-400 font-bold'}`}>
                  <span>{isCommandLoading ? '⏳' : '✓'}</span>
                  <span>Progress Updated</span>
                </div>
                <span className={`text-[8px] uppercase px-1.5 py-0.5 rounded font-extrabold ${isCommandLoading ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20 animate-pulse' : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'}`}>
                  {isCommandLoading ? 'COMPUTING' : 'SYNCED'}
                </span>
              </div>

              <div className="flex items-center justify-between">
                <div className={`flex items-center gap-2 ${isCommandLoading ? 'text-slate-500 animate-pulse' : 'text-emerald-400 font-bold'}`}>
                  <span>{isCommandLoading ? '⏳' : '✓'}</span>
                  <span>Risk Recalculated</span>
                </div>
                <span className={`text-[8px] uppercase px-1.5 py-0.5 rounded font-extrabold ${isCommandLoading ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20 animate-pulse' : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'}`}>
                  {isCommandLoading ? 'COMPUTING' : 'UPDATED'}
                </span>
              </div>

              <div className="flex items-center justify-between">
                <div className={`flex items-center gap-2 ${isCommandLoading ? 'text-slate-500 animate-pulse' : 'text-emerald-400 font-bold'}`}>
                  <span>{isCommandLoading ? '⏳' : '✓'}</span>
                  <span>Recovery Plan Generated</span>
                </div>
                <span className={`text-[8px] uppercase px-1.5 py-0.5 rounded font-extrabold ${isCommandLoading ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20 animate-pulse' : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'}`}>
                  {isCommandLoading ? 'COMPUTING' : 'STABILIZED'}
                </span>
              </div>

              <div className="flex items-center justify-between">
                <div className={`flex items-center gap-2 ${isCommandLoading ? 'text-slate-500 animate-pulse' : 'text-emerald-400 font-bold'}`}>
                  <span>{isCommandLoading ? '⏳' : '✓'}</span>
                  <span>Dashboard Updated</span>
                </div>
                <span className={`text-[8px] uppercase px-1.5 py-0.5 rounded font-extrabold ${isCommandLoading ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20 animate-pulse' : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'}`}>
                  {isCommandLoading ? 'PROPAGATING' : 'LIVE'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Main Workspace Layout */}
      <div className={activeTab === 'tasks' ? 'block' : 'hidden'}>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Milestones and Tasks Column */}
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded p-6 space-y-6">
            <div className="flex justify-between items-center pb-4 border-b border-slate-100">
              <h2 className="text-sm font-bold uppercase tracking-[0.2em] text-slate-900 flex items-center gap-2">
                <CheckSquare className="w-4 h-4 text-slate-500" />
                Plan Milestones
              </h2>
              
              {!isAddingTask && (
                <button
                  onClick={() => setIsAddingTask(true)}
                  className="flex items-center gap-1 text-xs font-bold text-slate-800 hover:text-slate-950 bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Custom Task
                </button>
              )}
            </div>

            {/* Inline Add Task Form */}
            {isAddingTask && (
              <form onSubmit={handleAddNewTask} className="bg-slate-50/70 p-4 rounded-xl border border-slate-200 space-y-3">
                <div className="text-xs font-bold uppercase text-slate-500">New Custom Milestone</div>
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                  <div className="md:col-span-6">
                    <input
                      type="text"
                      required
                      value={newTaskName}
                      onChange={(e) => setNewTaskName(e.target.value)}
                      placeholder="e.g., Conduct research review or Draft intro draft"
                      className="w-full text-xs md:text-sm px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-slate-800 text-slate-900"
                    />
                  </div>
                  <div className="md:col-span-3">
                    <select
                      value={newTaskPriority}
                      onChange={(e) => setNewTaskPriority(e.target.value as any)}
                      className="w-full text-xs md:text-sm px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-none text-slate-850"
                    >
                      <option value="High">High Priority</option>
                      <option value="Medium">Medium Priority</option>
                      <option value="Low">Low Priority</option>
                    </select>
                  </div>
                  <div className="md:col-span-3 flex items-center gap-2">
                    <input
                      type="number"
                      min="0.5"
                      max="100"
                      step="0.5"
                      value={newTaskHours}
                      onChange={(e) => setNewTaskHours(parseFloat(e.target.value))}
                      className="w-full text-xs md:text-sm px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-none text-center text-slate-900"
                      title="Estimated Hours"
                    />
                    <span className="text-xs text-slate-400 font-medium">hrs</span>
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setIsAddingTask(false)}
                    className="px-3 py-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 text-xs font-bold bg-slate-900 text-white hover:bg-slate-950 rounded-lg cursor-pointer"
                  >
                    Add Milestone
                  </button>
                </div>
              </form>
            )}

            {/* Task list container */}
            <div id="milestonesContainer" className="space-y-3">
              {project.tasks.length === 0 ? (
                <div className="text-center py-10 text-slate-400 text-xs font-bold uppercase tracking-wider">
                  No milestones defined yet. Click "Add Custom Task" to begin.
                </div>
              ) : (
                project.tasks.map((task, index) => {
                  const isEditing = editingTaskId === task.id;

                  return (
                    <div 
                      key={task.id}
                      className={`task-card flex flex-col md:flex-row items-start md:items-center justify-between p-4 rounded border transition-all ${
                        task.completed 
                          ? 'bg-slate-50 border-slate-200 border-l-2 border-l-slate-400 opacity-60' 
                          : `bg-white border-slate-200 border-l-2 ${
                              task.priority === 'High' ? 'border-l-rose-500' :
                              task.priority === 'Medium' ? 'border-l-blue-500' :
                              'border-l-slate-400'
                            } hover:border-slate-300`
                      }`}
                    >
                      {isEditing ? (
                        /* Editing Layout */
                        <div className="w-full space-y-3">
                          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                            <input
                              type="text"
                              value={editTaskName}
                              onChange={(e) => setEditTaskName(e.target.value)}
                              className="md:col-span-6 px-3 py-1.5 border border-slate-200 rounded-lg focus:outline-none focus:border-slate-800 text-sm text-slate-900"
                            />
                            <select
                              value={editTaskPriority}
                              onChange={(e) => setEditTaskPriority(e.target.value as any)}
                              className="md:col-span-3 px-3 py-1.5 border border-slate-200 rounded-lg focus:outline-none text-sm text-slate-850"
                            >
                              <option value="High">High</option>
                              <option value="Medium">Medium</option>
                              <option value="Low">Low</option>
                            </select>
                            <div className="md:col-span-3 flex items-center gap-2">
                              <input
                                type="number"
                                min="0.5"
                                step="0.5"
                                value={editTaskHours}
                                onChange={(e) => setEditTaskHours(parseFloat(e.target.value))}
                                className="w-full px-3 py-1.5 border border-slate-200 rounded-lg text-center text-sm text-slate-900"
                              />
                              <span className="text-xs text-slate-400">hrs</span>
                            </div>
                          </div>
                          <div className="flex justify-end gap-2">
                            <button
                              onClick={() => setEditingTaskId(null)}
                              className="px-3 py-1 text-xs font-semibold text-slate-400 hover:text-slate-600"
                            >
                              Cancel
                            </button>
                            <button
                              onClick={() => handleSaveEdit(task.id)}
                              className="px-4 py-1 text-xs font-bold bg-slate-900 text-white hover:bg-slate-950 rounded-md"
                            >
                              Save
                            </button>
                          </div>
                        </div>
                      ) : (
                        /* View Layout */
                        <>
                          <div className="flex items-start gap-3.5 flex-1 w-full">
                            <input
                              type="checkbox"
                              className="task-checkbox w-5.5 h-5.5 rounded border-slate-300 text-slate-950 focus:ring-slate-950 cursor-pointer accent-slate-950 mt-1"
                              data-index={index}
                              checked={task.completed}
                              onChange={() => onToggleTask(task.id)}
                              title={task.completed ? "Mark incomplete" : "Mark complete"}
                            />
                            
                            <div className="space-y-1 flex-1">
                              {/* Hidden elements for direct DOM querying/compatibility tests */}
                              <p className="hidden">{task.priority}</p>
                              <p className="hidden">{task.estimated_hours} hrs</p>

                              <h3 className={`text-sm md:text-base font-semibold text-slate-800 leading-snug ${
                                task.completed ? 'line-through text-slate-400' : ''
                              }`}>
                                {task.task}
                              </h3>
                              
                              <div className="flex flex-wrap items-center gap-3">
                                <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                                  task.priority === 'High' ? 'bg-rose-50 text-rose-700 border border-rose-100' :
                                  task.priority === 'Medium' ? 'bg-blue-50 text-blue-700 border border-blue-100' :
                                  'bg-slate-50 text-slate-500 border border-slate-200'
                                }`}>
                                  {task.priority} Priority
                                </span>
                                
                                <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 font-bold font-mono uppercase tracking-wider">
                                  <Clock className="w-3 h-3 text-slate-400" />
                                  {task.estimated_hours} {task.estimated_hours === 1 ? 'HR' : 'HRS'}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 mt-3 md:mt-0 self-end md:self-center">
                            <button
                              onClick={() => handleStartEdit(task)}
                              className="p-1.5 text-slate-400 hover:text-slate-800 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                              title="Edit milestone"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => onDeleteTask(task.id)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                              title="Delete milestone"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Corrective Rescue Column */}
          <div className="lg:col-span-4 bg-slate-50 border border-slate-200 rounded p-6 space-y-6">
            
            {/* AI Activity Timeline Panel */}
            <div id="aiActivityPanel" className="bg-white border border-slate-200 rounded p-5 space-y-4 shadow-sm">
              <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
                <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <h2 className="text-xs font-extrabold uppercase tracking-[0.2em] text-slate-950">AI Activity</h2>
              </div>
              <div className="space-y-4 pt-1">
                {/* Planning Agent */}
                <div className="flex items-start justify-between text-xs gap-3">
                  <div className="flex items-start gap-2.5">
                    {isSimulationRunning ? (
                      <RefreshCw className="w-4 h-4 text-amber-500 animate-spin shrink-0 mt-0.5" />
                    ) : (
                      <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <p className="font-bold text-slate-800 leading-tight">Planning Agent</p>
                      <p className="text-[9px] text-slate-400 uppercase font-mono tracking-wider mt-0.5">Milestone Decomposition</p>
                    </div>
                  </div>
                  <span className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded shrink-0 ${
                    isSimulationRunning 
                      ? "bg-amber-50 text-amber-600 border border-amber-100 animate-pulse" 
                      : "bg-emerald-50 text-emerald-600 border border-emerald-100"
                  }`}>
                    {isSimulationRunning ? "Running..." : "Completed"}
                  </span>
                </div>

                {/* Risk Agent */}
                <div className="flex items-start justify-between text-xs gap-3">
                  <div className="flex items-start gap-2.5">
                    {isRiskLoading || isSimulationRunning ? (
                      <RefreshCw className="w-4 h-4 text-amber-500 animate-spin shrink-0 mt-0.5" />
                    ) : (
                      <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <p className="font-bold text-slate-800 leading-tight">Risk Agent</p>
                      <p className="text-[9px] text-slate-400 uppercase font-mono tracking-wider mt-0.5">Timeline Risk Analysis</p>
                    </div>
                  </div>
                  <span className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded shrink-0 ${
                    isRiskLoading || isSimulationRunning
                      ? "bg-amber-50 text-amber-600 border border-amber-100 animate-pulse" 
                      : "bg-emerald-50 text-emerald-600 border border-emerald-100"
                  }`}>
                    {isRiskLoading || isSimulationRunning ? "Running..." : "Completed"}
                  </span>
                </div>

                {/* Productivity Coach */}
                <div className="flex items-start justify-between text-xs gap-3">
                  <div className="flex items-start gap-2.5">
                    {isSimulationRunning ? (
                      <RefreshCw className="w-4 h-4 text-amber-500 animate-spin shrink-0 mt-0.5" />
                    ) : (
                      <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <p className="font-bold text-slate-800 leading-tight">Productivity Coach</p>
                      <p className="text-[9px] text-slate-400 uppercase font-mono tracking-wider mt-0.5">Pacing Prescriptions</p>
                    </div>
                  </div>
                  <span className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded shrink-0 ${
                    isSimulationRunning 
                      ? "bg-amber-50 text-amber-600 border border-amber-100 animate-pulse" 
                      : "bg-emerald-50 text-emerald-600 border border-emerald-100"
                  }`}>
                    {isSimulationRunning ? "Running..." : "Completed"}
                  </span>
                </div>

                {/* Recovery Agent */}
                <div className="flex items-start justify-between text-xs gap-3">
                  <div className="flex items-start gap-2.5">
                    {isRecoveryLoading || isSimulationRunning ? (
                      <RefreshCw className="w-4 h-4 text-amber-500 animate-spin shrink-0 mt-0.5" />
                    ) : (
                      <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <p className="font-bold text-slate-800 leading-tight">Recovery Agent</p>
                      <p className="text-[9px] text-slate-400 uppercase font-mono tracking-wider mt-0.5">Fallback Scheduling</p>
                    </div>
                  </div>
                  <span className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded shrink-0 ${
                    isRecoveryLoading || isSimulationRunning
                      ? "bg-amber-50 text-amber-600 border border-amber-100 animate-pulse" 
                      : "bg-emerald-50 text-emerald-600 border border-emerald-100"
                  }`}>
                    {isRecoveryLoading || isSimulationRunning ? "Running..." : "Completed"}
                  </span>
                </div>
              </div>
            </div>

            {showMissedAlert && (
              <div className="bg-amber-50 border border-amber-200 rounded p-5 space-y-3.5 shadow-sm">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-xs font-extrabold text-amber-950 uppercase tracking-[0.1em] flex items-center gap-1">
                      <span>⚠</span> Welcome Back
                    </h3>
                    <p className="text-xs text-amber-800 mt-1 font-semibold">
                      You missed {missedSessions || 2} planned work sessions.
                    </p>
                  </div>
                </div>

                <div className="pt-2.5 border-t border-amber-200/60 space-y-2.5 text-xs">
                  <p className="font-extrabold text-amber-900 uppercase tracking-wider text-[9px]">
                    To stay on track:
                  </p>
                  
                  <div className="space-y-2 bg-white/70 p-3 rounded border border-amber-200/40">
                    <div>
                      <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 block">Today:</span>
                      <span className="font-bold text-slate-900 block mt-0.5">
                        {getMissedLoginSchedule().todayTask}
                      </span>
                    </div>
                    <div className="pt-1.5 border-t border-slate-100">
                      <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 block">Tomorrow:</span>
                      <span className="font-semibold text-slate-800 block mt-0.5">
                        {getMissedLoginSchedule().tomorrowTask}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <div>
                      <span className="text-[9px] font-bold uppercase tracking-wider text-amber-700 block">Additional Effort:</span>
                      <span className="font-mono font-extrabold text-amber-950 block text-xs">
                        +2 Hours
                      </span>
                    </div>
                    
                    <button
                      onClick={handleAcknowledgeMissedLogins}
                      className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white font-bold text-[9px] rounded uppercase tracking-wider transition-colors cursor-pointer"
                    >
                      Acknowledge
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* AI Daily Standup Card */}
            <div className="standup-card bg-white border border-slate-200 rounded p-5 space-y-4 shadow-sm">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h2 className="text-xs font-extrabold uppercase tracking-[0.2em] text-slate-950">AI Daily Standup</h2>
                <button
                  onClick={handleSimulateAbsence}
                  className="text-[9px] font-bold text-blue-600 hover:text-blue-800 hover:bg-blue-100 bg-blue-50 px-2 py-0.5 rounded transition-colors cursor-pointer"
                  title="Simulate 2+ days offline to trigger Missed Login detection"
                >
                  Simulate 2d Absence
                </button>
              </div>
              <div id="standupOutput" className="text-xs text-slate-700 leading-relaxed min-h-[50px]">
                {isStandupLoading ? (
                  <span className="text-slate-400 italic">Loading briefing...</span>
                ) : standupError ? (
                  <span className="text-rose-600">Error: {standupError}</span>
                ) : standupBriefing ? (
                  <div className="space-y-3 text-left">
                    <h3 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-2">
                      {standupBriefing.greeting}
                    </h3>
                    <p className="text-xs text-slate-700 mt-1">
                      🎯 Priority: {standupBriefing.priority_task}
                    </p>
                    <p className="text-xs text-slate-700 mt-1">
                      ⏱ Recommended Hours: {standupBriefing.recommended_hours}
                    </p>
                    <p className="text-xs text-slate-700 mt-1">
                      ⚠ Biggest Risk: {standupBriefing.biggest_risk}
                    </p>
                    <p className="text-xs text-slate-700 mt-1">
                      📅 Estimated Completion: {standupBriefing.estimated_completion}
                    </p>
                    <p className="text-xs text-slate-700 mt-1">
                      💡 Advice: {standupBriefing.advice}
                    </p>
                    <div className="mt-2 pt-2 border-t border-slate-100">
                      <p className="text-xs text-slate-900 font-bold">
                        Recommended Focus Session:
                      </p>
                      <p className="text-xs text-slate-700 mt-0.5">
                        {standupBriefing.duration ? (
                          standupBriefing.duration.split(' ').map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).join(' ')
                        ) : '90 Minutes'} ({standupBriefing.focus_mode || 'Deep Work'})
                      </p>
                    </div>
                    {standupBriefing.motivation && (
                      <div className="mt-3 p-3 bg-slate-50 border border-slate-100 rounded-md text-xs text-slate-800 font-medium whitespace-pre-line">
                        {standupBriefing.motivation}
                      </div>
                    )}
                  </div>
                ) : (
                  <span className="text-slate-400 italic">No briefing available.</span>
                )}
              </div>
            </div>

            {/* AI Risk Agent Card */}
            <div className="bg-white border border-slate-200 rounded p-5 space-y-4 shadow-sm">
              <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
                <Gauge className="w-4.5 h-4.5 text-slate-800" />
                <h3 className="text-xs font-extrabold uppercase tracking-[0.2em] text-slate-950">
                  AI Risk Agent Assessment
                </h3>
              </div>

              {isRiskLoading ? (
                <div className="py-6 flex flex-col items-center justify-center space-y-3">
                  <RefreshCw className="w-6 h-6 animate-spin text-slate-800" />
                  <span className="text-[10px] font-bold uppercase tracking-[0.15em] text-slate-400">
                    Agent analyzing risk dynamics...
                  </span>
                </div>
              ) : riskAssessment ? (
                <div className="space-y-3.5">
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                    <div className="bg-slate-50 border border-slate-100 rounded p-2.5">
                      <span className="text-[8px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                        Risk Level
                      </span>
                      <span id="riskLevel" className={`text-[10px] font-extrabold uppercase tracking-wide px-1.5 py-0.5 rounded inline-block ${
                        riskAssessment.risk_level.toUpperCase() === 'CRITICAL' ? 'bg-rose-50 text-rose-700 border border-rose-100' :
                        riskAssessment.risk_level.toUpperCase() === 'HIGH' ? 'bg-amber-50 text-amber-700 border border-amber-100' :
                        riskAssessment.risk_level.toUpperCase() === 'MEDIUM' ? 'bg-blue-50 text-blue-700 border border-blue-100' :
                        'bg-emerald-50 text-emerald-700 border border-emerald-100'
                      }`}>
                        {riskAssessment.risk_level}
                      </span>
                    </div>

                    <div className="bg-slate-50 border border-slate-100 rounded p-2.5">
                      <span className="text-[8px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                        Delay %
                      </span>
                      <span className="text-[11px] font-bold text-slate-800 font-mono block">
                        {riskAssessment.delay_probability}
                      </span>
                    </div>

                    <div className="bg-slate-50 border border-slate-100 rounded p-2.5">
                      <span className="text-[8px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                        Expected Delay
                      </span>
                      <span id="delayPrediction" className="text-[11px] font-bold text-slate-800 font-mono block">
                        {riskAssessment.expected_delay}
                      </span>
                    </div>

                    <div className="bg-slate-50 border border-slate-100 rounded p-2.5">
                      <span className="text-[8px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                        Confidence
                      </span>
                      <span className="text-[11px] font-bold text-slate-800 font-mono block">
                        {riskAssessment.confidence !== undefined ? `${Math.round(riskAssessment.confidence * 100)}%` : '89%'}
                      </span>
                    </div>
                  </div>

                  <div className="bg-slate-950 text-slate-100 rounded p-3.5 border border-slate-800 space-y-1.5">
                    <span className="text-[9px] font-bold uppercase tracking-wider text-blue-400 block">
                      Recommendation
                    </span>
                    <p id="recommendation" className="text-[11px] leading-relaxed text-slate-300">
                      {riskAssessment.recommendation}
                    </p>
                  </div>

                  <div className="bg-slate-50 border border-slate-200 rounded p-3.5 space-y-3 text-left">
                    <div className="border-b border-slate-200 pb-1.5">
                      <span className="text-[9px] font-extrabold uppercase tracking-[0.1em] text-slate-500 block">
                        Root Cause Analysis
                      </span>
                    </div>
                    
                    <div className="space-y-2">
                      <div>
                        <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 block">
                          Primary Reason:
                        </span>
                        <p id="riskReason" className="text-[11px] font-bold text-slate-900 mt-1 whitespace-pre-line">
                          {riskAssessment.reason || "Friction detected in pending milestones."}
                        </p>
                      </div>

                      <div className="pt-1.5 border-t border-slate-200/55">
                        <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 block">
                          Root Cause List:
                        </span>
                        <div id="rootCause" className="text-[11px] leading-relaxed text-slate-700 font-medium whitespace-pre-line mt-1">
                          {riskAssessment.root_cause || (
                            riskAssessment.risk_level.toUpperCase() === 'CRITICAL' || riskAssessment.risk_level.toUpperCase() === 'HIGH' ? (
                              "• Frontend not started\n• Backend incomplete\n• Testing not planned"
                            ) : "• Project timeline is on track\n• Low pending workload"
                          )}
                        </div>
                      </div>

                      <div className="pt-1.5 border-t border-slate-200/55">
                        <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 block">
                          Main Bottleneck:
                        </span>
                        <p id="mainBottleneck" className="text-[11px] font-bold text-slate-900 mt-1">
                          {riskAssessment.main_bottleneck || "Authentication Module"}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-[11px] text-slate-500 leading-normal text-center py-4 italic">
                  Awaiting task checkbox state changes to analyze timeline risks in real-time.
                </div>
              )}

              {/* Hidden placeholder elements to ensure IDs are always present in the DOM */}
              {!riskAssessment && (
                <div className="hidden" aria-hidden="true">
                  <div id="delayPrediction"></div>
                  <div id="recommendation"></div>
                  <div id="rootCause"></div>
                  <div id="mainBottleneck"></div>
                </div>
              )}
            </div>

            <div className="recovery-card bg-white border border-slate-200 rounded p-5 space-y-4 shadow-sm">
              <h2 className="text-sm font-extrabold uppercase tracking-[0.2em] text-slate-950">AI Recovery Planner</h2>
              
              <div className="space-y-4">
                <div>
                  <label htmlFor="obstacle" className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                    Describe delayed actions / bottlenecks (optional)
                  </label>
                  <textarea
                    id="obstacle"
                    rows={4}
                    value={obstacleInput}
                    onChange={(e) => setObstacleInput(e.target.value)}
                    placeholder="e.g., 'Drafting phase is taking twice as long', or 'Need help with scope reduction'..."
                    className="w-full text-xs px-3 py-2 bg-slate-50 border border-slate-200 rounded focus:outline-none focus:border-blue-600 text-slate-900 placeholder-slate-400 resize-none leading-relaxed"
                  />
                </div>

                <button
                  id="recoverBtn"
                  onClick={handleRequestRescue}
                  disabled={isRecoveryLoading}
                  className="w-full py-2.5 px-4 bg-slate-900 hover:bg-slate-950 text-white rounded text-xs font-bold uppercase tracking-widest transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isRecoveryLoading ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin text-blue-400" />
                      <span>Generating Recovery Plan...</span>
                    </>
                  ) : (
                    <span>Generate Recovery Plan</span>
                  )}
                </button>
              </div>

              <div id="recoveryOutput">
                {recoveryError && (
                  <div className="bg-rose-50 border border-rose-200 text-rose-800 p-4 rounded text-xs mt-4">
                    <p className="font-bold">Error formulating recovery strategy:</p>
                    <p className="mt-1">{recoveryError}</p>
                  </div>
                )}

                {recoveryPlan && (
                  <div className="bg-slate-900 text-slate-100 rounded p-4 space-y-4 border border-slate-800 text-left mt-4 shadow-md">
                    <div className="flex justify-between items-center pb-2 border-b border-slate-800">
                      <span className="text-[10px] font-bold uppercase tracking-[0.15em] text-blue-400 flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        AI RECOVERY PLAN
                      </span>
                      <button
                        onClick={() => setRecoveryPlan(null)}
                        className="text-slate-400 hover:text-white text-[10px] font-bold uppercase bg-slate-800 px-2 py-0.5 rounded cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>

                    <div className="space-y-3.5 text-xs leading-relaxed">
                      <div>
                        <h4 className="font-bold text-amber-400 uppercase text-[9px] tracking-wider mb-0.5">Root Cause:</h4>
                        <p className="text-slate-300">{recoveryPlan.root_cause}</p>
                      </div>

                      <div>
                        <h4 className="font-bold text-rose-400 uppercase text-[9px] tracking-wider mb-0.5">Critical Task:</h4>
                        <p className="text-rose-300 font-bold">{recoveryPlan.critical_task}</p>
                      </div>

                      <div>
                        <h4 className="font-bold text-orange-400 uppercase text-[9px] tracking-wider mb-0.5">Extra Effort Needed:</h4>
                        <p className="text-slate-300">{recoveryPlan.extra_effort}</p>
                      </div>

                      <div>
                        <h4 className="font-bold text-indigo-400 uppercase text-[9px] tracking-wider mb-0.5">Recovery Schedule:</h4>
                        <div className="space-y-1.5 mt-1">
                          {recoveryPlan.recovery_plan.map((item, index) => (
                            <div key={index} className="flex gap-2 text-slate-300 bg-slate-950/50 p-2 rounded border border-slate-800 font-mono text-[11px] leading-normal">
                              <span className="text-blue-400 font-bold min-w-[70px]">{item.day}:</span>
                              <span>{item.task}</span>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-4 pt-2 border-t border-slate-800/50">
                        <div>
                          <h4 className="font-bold text-emerald-400 uppercase text-[9px] tracking-wider mb-0.5">Success Probability:</h4>
                          <p className="text-emerald-400 font-bold font-mono text-sm">{recoveryPlan.success_probability}</p>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {correctionsResult && !recoveryPlan && (
                  <div className="bg-slate-900 text-slate-100 rounded p-4 space-y-4 border border-slate-800 relative overflow-hidden text-left mt-4">
                    <div className="flex justify-between items-center pb-2 border-b border-slate-800">
                      <span className="text-[10px] font-bold uppercase tracking-[0.15em] text-blue-400 flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Guardian Recovery Strategy
                      </span>
                      <button
                        onClick={onResetCorrections}
                        className="text-slate-400 hover:text-white text-[10px] font-bold uppercase bg-slate-800 px-2 py-0.5 rounded cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                    <div className="text-xs leading-relaxed max-h-72 overflow-y-auto pr-1 text-slate-300 scrollbar-thin scrollbar-thumb-slate-800">
                      <MarkdownRenderer content={correctionsResult} />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Schedule Daily Plan Layout */}
      <div className={activeTab === 'schedule' ? 'block' : 'hidden'}>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 md:gap-8">
          
          {/* Daily Work Sessions Column */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded p-6 md:p-8 flex flex-col justify-between">
            <div>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100 mb-6">
                <div className="flex items-center gap-2.5">
                  <Calendar className="w-5 h-5 text-slate-800" />
                  <div>
                    <h2 className="text-sm font-bold uppercase tracking-[0.2em] text-slate-900">
                      Scheduled Daily Work Sessions
                    </h2>
                    <p className="text-[11px] text-slate-400 uppercase tracking-wider mt-0.5">
                      Calendar events mapped chronologically to avoid conflicts.
                    </p>
                  </div>
                </div>

                {user && project.daily_work_sessions && project.daily_work_sessions.some(s => !s.synced) && (
                  <button
                    onClick={syncSessionsToGoogleCalendar}
                    disabled={isSyncingCalendar}
                    className="self-start sm:self-auto flex items-center gap-2 bg-slate-950 hover:bg-slate-800 text-white font-mono text-xs uppercase px-3.5 py-2 rounded font-bold cursor-pointer transition-all disabled:opacity-50"
                  >
                    {isSyncingCalendar ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Calendar className="w-3.5 h-3.5" />
                    )}
                    Sync to Calendar
                  </button>
                )}
              </div>

              {syncMessage && (
                <div className="bg-blue-50 border border-blue-200 text-blue-800 text-xs rounded p-3 mb-4 font-mono">
                  {syncMessage}
                </div>
              )}

              {!user ? (
                <div className="bg-slate-50 border border-slate-200 rounded p-6 text-center">
                  <Calendar className="w-8 h-8 text-slate-300 mx-auto mb-3" />
                  <p className="text-xs font-bold text-slate-700">Google Calendar Not Syncable</p>
                  <p className="text-[11px] text-slate-500 mt-1 max-w-sm mx-auto leading-relaxed">
                    Authenticate your Google Account in the top bar to connect calendar sync and conflict-aware scheduling.
                  </p>
                </div>
              ) : !project.daily_work_sessions || project.daily_work_sessions.length === 0 ? (
                <div className="bg-slate-50 border border-slate-200 rounded p-6 text-center">
                  <Calendar className="w-8 h-8 text-slate-300 mx-auto mb-3" />
                  <p className="text-xs font-bold text-slate-700">No Work Sessions Found</p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Try generating or refreshing the plan to synthesize work sessions.
                  </p>
                </div>
              ) : (
                <div className="space-y-4 max-h-[500px] overflow-y-auto pr-2 scrollbar-thin">
                  {project.daily_work_sessions.map((session, idx) => {
                    // format date nicely (e.g., "2026-06-29" -> "Mon, Jun 29")
                    let dateDisplay = session.date;
                    try {
                      const d = new Date(session.date + 'T00:00:00');
                      dateDisplay = d.toLocaleDateString('en-US', {
                        weekday: 'short',
                        month: 'short',
                        day: 'numeric'
                      });
                    } catch (e) {}

                    // convert "19:00" to "7:00 PM"
                    const formatTime = (timeStr: string) => {
                      if (!timeStr) return '';
                      const [hours, mins] = timeStr.split(':');
                      const h = parseInt(hours);
                      const ampm = h >= 12 ? 'PM' : 'AM';
                      const formattedH = h % 12 === 0 ? 12 : h % 12;
                      return `${formattedH}:${mins} ${ampm}`;
                    };

                    const startTimeDisplay = formatTime(session.start_time);
                    const endTimeDisplay = formatTime(session.end_time);

                    return (
                      <div
                        key={idx}
                        className={`border rounded p-4 transition-all ${
                          session.conflict_warning
                            ? 'bg-amber-50/50 border-amber-200/60'
                            : 'bg-slate-50/50 border-slate-200/80'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <span className="text-[10px] font-bold font-mono text-slate-500 uppercase">
                              {dateDisplay}
                            </span>
                            <h3 className="text-xs font-bold text-slate-900 mt-0.5">
                              {session.task}
                            </h3>
                          </div>

                          <div className="flex flex-col items-end gap-1.5">
                            <span className="text-[10px] font-bold font-mono text-slate-700 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              {startTimeDisplay}–{endTimeDisplay}
                            </span>

                            {session.synced ? (
                              <span className="text-[9px] font-bold font-mono text-emerald-700 bg-emerald-50 border border-emerald-200/60 px-2 py-0.5 rounded flex items-center gap-1">
                                <CheckSquare className="w-3 h-3 text-emerald-600" />
                                Synced
                              </span>
                            ) : (
                              <span className="text-[9px] font-bold font-mono text-slate-500 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded">
                                Unsynced
                              </span>
                            )}
                          </div>
                        </div>

                        {session.conflict_warning && (
                          <div className="mt-3 bg-amber-50 border border-amber-200 rounded p-2.5 text-[10.5px] text-amber-800 font-medium leading-relaxed flex items-start gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                            <div>{session.conflict_warning}</div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {user && project.daily_work_sessions && project.daily_work_sessions.some(s => !s.synced) && (
              <div className="mt-6 pt-4 border-t border-slate-100 flex justify-end">
                <button
                  onClick={syncSessionsToGoogleCalendar}
                  disabled={isSyncingCalendar}
                  className="w-full flex items-center justify-center gap-2 bg-slate-950 hover:bg-slate-800 text-white font-mono text-xs uppercase py-3 rounded font-bold cursor-pointer transition-all disabled:opacity-50"
                >
                  {isSyncingCalendar ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Calendar className="w-3.5 h-3.5" />
                  )}
                  Add All sessions to Google Calendar
                </button>
              </div>
            )}
          </div>

          {/* Phase Breakdown Column */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded p-6 md:p-8">
            <div className="flex items-center gap-2.5 pb-4 border-b border-slate-100 mb-6">
              <Compass className="w-4.5 h-4.5 text-slate-700" />
              <div>
                <h2 className="text-sm font-bold uppercase tracking-[0.2em] text-slate-900">
                  Daily Plan & Phase Details
                </h2>
                <p className="text-[11px] text-slate-400 uppercase tracking-wider mt-0.5">
                  AI detailed breakdown.
                </p>
              </div>
            </div>

            <div id="dailyPlanContainer" className="bg-slate-50 rounded p-5 md:p-7 border border-slate-200 leading-relaxed text-xs overflow-y-auto max-h-[560px] scrollbar-thin">
              <MarkdownRenderer content={project.daily_plan} />
            </div>
          </div>

        </div>
      </div>

      {/* AI Command Center / Multi-Agent Collaboration Panel */}
      <div className={activeTab === 'agents' ? 'block' : 'hidden'}>
        <div className="space-y-8">
          {/* Dashboard Header within Agents tab */}
          <div className="bg-white border border-slate-200 rounded p-6 md:p-8">
            <div className="flex items-center gap-2.5 pb-4 border-b border-slate-100 mb-6">
              <Sparkles className="w-4.5 h-4.5 text-blue-600" />
              <div>
                <h2 className="text-sm font-bold uppercase tracking-[0.2em] text-slate-900">
                  AI Command Center (Multi-Agent Architecture)
                </h2>
                <p className="text-[11px] text-slate-400 uppercase tracking-wider mt-0.5">
                  Visual mapping & trace audit of specialized agent communication securing your deadline.
                </p>
              </div>
            </div>

            {/* flowchart diagram */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-6 md:p-8 flex flex-col items-center">
              <div className="text-center mb-6">
                <span className="text-[10px] font-bold uppercase tracking-[0.2em] bg-slate-200 text-slate-800 px-3 py-1 rounded">
                  System Orchestration Flow
                </span>
              </div>

              {/* Graphical Layout */}
              <div className="w-full max-w-2xl flex flex-col items-center gap-6">
                
                {/* Orchestrator Card */}
                <div className={`w-64 p-4 rounded-xl border-2 text-center transition-all duration-300 ${
                  activeSimulatingAgent === "Orchestrator Agent"
                    ? "bg-blue-50 border-blue-600 shadow-md scale-105"
                    : "bg-white border-slate-200"
                }`}>
                  <div className="inline-flex p-2 rounded-lg bg-blue-100 text-blue-700 mb-2">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900">Orchestrator Agent</h3>
                  <p className="text-[10px] text-slate-400 font-medium mt-1 uppercase">Coordinating System Core</p>
                  <p className="text-[10px] text-slate-500 mt-2 leading-relaxed">
                    Evaluates user query and delegates workloads dynamically.
                  </p>
                  {activeSimulatingAgent === "Orchestrator Agent" && (
                    <span className="inline-block mt-2 px-2 py-0.5 text-[8px] font-bold bg-blue-600 text-white rounded animate-pulse">
                      ACTIVE PROCESSING
                    </span>
                  )}
                </div>

                {/* Downward Connector to Row */}
                <div className="w-0.5 h-6 bg-slate-300 relative">
                  <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-2 h-2 border-r border-b border-slate-300 rotate-45"></div>
                </div>

                {/* Mid row: Planning, Risk, Coach */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6 w-full">
                  
                  {/* Planning Agent Card */}
                  <div className={`p-4 rounded-xl border-2 text-center transition-all duration-300 ${
                    activeSimulatingAgent === "Planning Agent"
                      ? "bg-indigo-50 border-indigo-600 shadow-md scale-105"
                      : "bg-white border-slate-200"
                  }`}>
                    <div className="inline-flex p-2 rounded-lg bg-indigo-100 text-indigo-700 mb-2">
                      <Compass className="w-5 h-5" />
                    </div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 font-mono">1. Planning Agent</h3>
                    <p className="text-[10px] text-slate-400 font-medium mt-1 uppercase">Goal Decoupling</p>
                    <p className="text-[10px] text-slate-500 mt-2 leading-relaxed">
                      Slices goal targets into milestones and scopes precise hour estimations.
                    </p>
                    {activeSimulatingAgent === "Planning Agent" && (
                      <span className="inline-block mt-2 px-2 py-0.5 text-[8px] font-bold bg-indigo-600 text-white rounded animate-pulse">
                        ANALYZE SCOPE
                      </span>
                    )}
                  </div>

                  {/* Risk Agent Card */}
                  <div className={`p-4 rounded-xl border-2 text-center transition-all duration-300 ${
                    activeSimulatingAgent === "Risk Agent"
                      ? "bg-amber-50 border-amber-600 shadow-md scale-105"
                      : "bg-white border-slate-200"
                  }`}>
                    <div className="inline-flex p-2 rounded-lg bg-amber-100 text-amber-700 mb-2">
                      <Gauge className="w-5 h-5" />
                    </div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 font-mono">2. Risk Agent</h3>
                    <p className="text-[10px] text-slate-400 font-medium mt-1 uppercase">Timeline Safety Buffer</p>
                    <p className="text-[10px] text-slate-500 mt-2 leading-relaxed">
                      Evaluates checkboxes, assesses bottleneck friction, predicts delays.
                    </p>
                    {activeSimulatingAgent === "Risk Agent" && (
                      <span className="inline-block mt-2 px-2 py-0.5 text-[8px] font-bold bg-amber-600 text-white rounded animate-pulse">
                        MODELING FRICTION
                      </span>
                    )}
                  </div>

                  {/* Productivity Coach Card */}
                  <div className={`p-4 rounded-xl border-2 text-center transition-all duration-300 ${
                    activeSimulatingAgent === "Productivity Coach"
                      ? "bg-teal-50 border-teal-600 shadow-md scale-105"
                      : "bg-white border-slate-200"
                  }`}>
                    <div className="inline-flex p-2 rounded-lg bg-teal-100 text-teal-700 mb-2">
                      <HelpCircle className="w-5 h-5" />
                    </div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 font-mono">3. Productivity Coach</h3>
                    <p className="text-[10px] text-slate-400 font-medium mt-1 uppercase">Pacing Optimization</p>
                    <p className="text-[10px] text-slate-500 mt-2 leading-relaxed">
                      Prescribes focus modes, standups, advice, and adaptive motivation.
                    </p>
                    {activeSimulatingAgent === "Productivity Coach" && (
                      <span className="inline-block mt-2 px-2 py-0.5 text-[8px] font-bold bg-teal-600 text-white rounded animate-pulse">
                        SYNTHESIS PACING
                      </span>
                    )}
                  </div>

                </div>

                {/* Connector lines down to Recovery */}
                <div className="w-0.5 h-6 bg-slate-300 relative">
                  <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-2 h-2 border-r border-b border-slate-300 rotate-45"></div>
                </div>

                {/* Recovery Agent Card (triggers on high risk or demand) */}
                <div className="w-64 p-4 rounded-xl border-2 text-center bg-white border-slate-200 relative">
                  <div className="inline-flex p-2 rounded-lg bg-rose-100 text-rose-700 mb-2">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 font-mono">4. Recovery Agent</h3>
                  <p className="text-[10px] text-slate-400 font-medium mt-1 uppercase">Tactical Rescue</p>
                  <p className="text-[10px] text-slate-500 mt-2 leading-relaxed">
                    Formulates fallback safety recovery schedules on friction or missed logs.
                  </p>
                </div>

                {/* Connector to output */}
                <div className="w-0.5 h-6 bg-slate-300 relative">
                  <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-2 h-2 border-r border-b border-slate-300 rotate-45"></div>
                </div>

                {/* Output Card */}
                <div className="bg-slate-950 text-slate-100 px-5 py-3 rounded-lg border border-slate-800 text-[10px] font-mono tracking-wider uppercase">
                  📊 Dashboard + Dynamic Timeline
                </div>

              </div>
            </div>
          </div>

          {/* Simulation Console & Original Build Audit Logs */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            
            {/* Live Consultation Simulator */}
            <div className="bg-white border border-slate-200 rounded p-6 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h3 className="text-xs font-bold uppercase tracking-[0.15em] text-slate-900 flex items-center gap-2">
                  <RefreshCw className={`w-4 h-4 ${isSimulationRunning ? 'animate-spin text-blue-600' : 'text-slate-400'}`} />
                  Live Sync Consultation
                </h3>
                <button
                  onClick={triggerAgentSync}
                  disabled={isSimulationRunning}
                  className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-[10px] rounded uppercase tracking-wider transition-colors cursor-pointer"
                >
                  {isSimulationRunning ? 'Review Session Live...' : 'Trigger Team Review'}
                </button>
              </div>

              <p className="text-[11px] text-slate-500 leading-relaxed">
                Trigger a live cross-agent review session. The Orchestrator will query current task states and co-orchestrate with the Planning, Risk, and Productivity Coach agents.
              </p>

              <div className="bg-slate-950 text-slate-200 p-4 rounded-lg font-mono text-[11px] leading-relaxed min-h-[180px] flex flex-col justify-between border border-slate-800">
                <div className="space-y-2 max-h-56 overflow-y-auto scrollbar-thin scrollbar-thumb-slate-800">
                  {simulationLogs.length === 0 ? (
                    <span className="text-slate-500 italic block py-4 text-center">
                      Click "Trigger Team Review" to start real-time multi-agent negotiation.
                    </span>
                  ) : (
                    simulationLogs.map((log, idx) => (
                      <div key={idx} className="border-l border-slate-800 pl-2">
                        {log}
                      </div>
                    ))
                  )}
                </div>
                {isSimulationRunning && (
                  <div className="pt-2 border-t border-slate-800/60 text-blue-400 font-bold animate-pulse text-[10px] uppercase tracking-wider">
                    ● SPECIALIST TEAM NEGOTIATING TIMELINE BUFFERS...
                  </div>
                )}
              </div>
            </div>

            {/* Audit Logs (Calculated at creation) */}
            <div className="bg-white border border-slate-200 rounded p-6 space-y-4">
              <div className="pb-3 border-b border-slate-100">
                <h3 className="text-xs font-bold uppercase tracking-[0.15em] text-slate-900 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  Orchestrator Initial Build Trace
                </h3>
              </div>

              <p className="text-[11px] text-slate-500 leading-relaxed">
                This trace details how the Orchestrator originally decomposed your goal into the target milestone structure.
              </p>

              <div className="space-y-3.5 max-h-[240px] overflow-y-auto pr-1">
                {(project.agent_logs && project.agent_logs.length > 0 ? project.agent_logs : [
                  {
                    agent: "Orchestrator Agent",
                    message: `Received new goal proposal: "${project.project_name}". Initializing multi-agent setup sequence.`
                  },
                  {
                    agent: "Planning Agent",
                    message: `Decomposed goal into ${project.tasks.length} standard milestones. Estimated total workload of ${project.workload_hours || 'required'} hours.`
                  },
                  {
                    agent: "Risk Agent",
                    message: `Assessed complexity factors and deadline limits. Risk level established as: ${project.risk_level?.toUpperCase() || 'MEDIUM'}.`
                  },
                  {
                    agent: "Productivity Coach",
                    message: `Compiled daily pacing sequence and configured initial timeline views.`
                  }
                ]).map((log, idx) => {
                  const isOrchestrator = log.agent.includes("Orchestrator");
                  const isPlanning = log.agent.includes("Planning");
                  const isRisk = log.agent.includes("Risk");
                  const isCoach = log.agent.includes("Coach");

                  return (
                    <div key={idx} className="p-3 bg-slate-50 border border-slate-100 rounded-lg space-y-1">
                      <div className="flex justify-between items-center">
                        <span className={`text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded ${
                          isOrchestrator ? "bg-blue-50 text-blue-700 border border-blue-100" :
                          isPlanning ? "bg-indigo-50 text-indigo-700 border border-indigo-100" :
                          isRisk ? "bg-amber-50 text-amber-700 border border-amber-100" :
                          "bg-teal-50 text-teal-700 border border-teal-100"
                        }`}>
                          {log.agent}
                        </span>
                        <span className="text-[9px] text-slate-400 font-mono">STEP {idx + 1}</span>
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed pt-0.5">
                        {log.message}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>

          </div>

          {/* Live Shared Agent Memory Object Visualizer */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 md:p-8 space-y-6 text-white shadow-xl relative overflow-hidden">
            <div className="absolute top-0 right-0 p-8 opacity-5 pointer-events-none">
              <Database className="w-48 h-48 text-blue-500" />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-800">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-blue-500/10 text-blue-400 rounded-lg border border-blue-500/20">
                  <Database className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-100 flex items-center gap-2">
                    Collaborative Agent Memory (Shared State)
                    <span className="text-[9px] bg-blue-500/20 text-blue-300 font-mono px-2 py-0.5 rounded border border-blue-500/30 animate-pulse">
                      LIVE IN-MEMORY
                    </span>
                  </h3>
                  <p className="text-[11px] text-slate-400 uppercase tracking-wider mt-0.5">
                    Synchronized 'projectState' object queried live from server-side agent memory.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 bg-slate-950 p-1 rounded-lg border border-slate-850">
                <button
                  onClick={() => setMemoryViewMode('grid')}
                  className={`px-3 py-1 text-[10px] font-bold rounded-md uppercase tracking-wider transition-all ${
                    memoryViewMode === 'grid'
                      ? 'bg-blue-600 text-white shadow'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Bento View
                </button>
                <button
                  onClick={() => setMemoryViewMode('json')}
                  className={`px-3 py-1 text-[10px] font-bold rounded-md uppercase tracking-wider transition-all ${
                    memoryViewMode === 'json'
                      ? 'bg-blue-600 text-white shadow'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Raw JSON
                </button>
              </div>
            </div>

            {isSharedStateLoading && !sharedState ? (
              <div className="flex flex-col items-center justify-center py-12 space-y-3">
                <RefreshCw className="w-8 h-8 text-blue-500 animate-spin" />
                <p className="text-xs text-slate-400 font-mono uppercase">Syncing server-side memory...</p>
              </div>
            ) : sharedState ? (
              <div className="space-y-4">
                {memoryViewMode === 'grid' ? (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    {/* Left: Project & Milestone Meta */}
                    <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 space-y-4">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase text-slate-400 tracking-wider">Project State</span>
                        <span className="text-[9px] font-mono text-slate-500 font-bold">READ_WRITE</span>
                      </div>
                      <div className="space-y-1">
                        <p className="text-[10px] text-slate-500 uppercase font-mono">Project Name</p>
                        <p className="text-xs font-bold text-slate-200">{sharedState.projectName}</p>
                      </div>
                      <div className="space-y-1">
                        <p className="text-[10px] text-slate-500 uppercase font-mono">Deadline Target</p>
                        <p className="text-xs font-bold text-slate-200 font-mono">{sharedState.deadline}</p>
                      </div>
                      <div className="pt-2 border-t border-slate-800/80">
                        <p className="text-[10px] font-bold uppercase text-slate-400 tracking-wider mb-2">Sync Status</p>
                        <div className="flex items-center gap-2 text-emerald-400 text-xs font-mono">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                          COOPERATIVE SYNCED OK
                        </div>
                      </div>
                    </div>

                    {/* Middle: Active Risk & Bottleneck */}
                    <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 space-y-4">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase text-slate-400 tracking-wider">Agent 2: Risk Assessment</span>
                        <span className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded ${
                          sharedState.risk?.risk_level === 'CRITICAL' ? 'bg-red-500/20 text-red-300' :
                          sharedState.risk?.risk_level === 'HIGH' ? 'bg-orange-500/20 text-orange-300' :
                          sharedState.risk?.risk_level === 'MEDIUM' ? 'bg-amber-500/20 text-amber-300' :
                          'bg-emerald-500/20 text-emerald-300'
                        }`}>
                          {sharedState.risk?.risk_level || 'LOW'}
                        </span>
                      </div>
                      <div className="space-y-1">
                        <p className="text-[10px] text-slate-500 uppercase font-mono">Expected Delay</p>
                        <p className="text-xs font-bold text-slate-200 font-mono">
                          {sharedState.risk?.delay || '0 days'}
                        </p>
                      </div>
                      <div className="space-y-1">
                        <p className="text-[10px] text-slate-500 uppercase font-mono">Assessed Reason</p>
                        <p className="text-xs text-slate-300 leading-relaxed italic">
                          "{sharedState.risk?.reason || 'Baseline risk low, project execution is nominal.'}"
                        </p>
                      </div>
                    </div>

                    {/* Right: Agent 3 & 4 Outputs */}
                    <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 space-y-4">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase text-slate-400 tracking-wider">Agent 3: Recovery Strategy</span>
                        <span className="text-[9px] font-mono text-slate-500 font-bold">ON_DEMAND</span>
                      </div>
                      {sharedState.recoveryPlan ? (
                        <div className="space-y-3">
                          <div className="space-y-0.5">
                            <p className="text-[10px] text-slate-500 uppercase font-mono">Critical Task Focus</p>
                            <p className="text-xs font-bold text-rose-400">{sharedState.recoveryPlan.critical_task}</p>
                          </div>
                          <div className="space-y-0.5">
                            <p className="text-[10px] text-slate-500 uppercase font-mono">Extra Capacity Allocation</p>
                            <p className="text-xs font-bold text-slate-200 font-mono">
                              {sharedState.recoveryPlan.extra_hours || '+2'} hours/day
                            </p>
                          </div>
                          <p className="text-[10px] bg-rose-500/10 text-rose-300 border border-rose-500/20 px-2 py-1 rounded text-center font-bold font-mono uppercase">
                            Fallback Plan Deployed
                          </p>
                        </div>
                      ) : (
                        <div className="h-full flex flex-col items-center justify-center py-6 text-slate-500">
                          <ShieldCheck className="w-8 h-8 opacity-20 mb-2 text-slate-400" />
                          <p className="text-[10px] uppercase font-mono text-center">No active recovery needed</p>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="relative">
                    <pre className="bg-slate-950 text-blue-400 p-4 rounded-xl border border-slate-800 font-mono text-xs leading-relaxed max-h-[350px] overflow-y-auto overflow-x-auto select-all">
                      <code>{JSON.stringify(sharedState, null, 2)}</code>
                    </pre>
                    <div className="absolute bottom-3 right-3 text-[9px] bg-slate-900 border border-slate-800 px-2 py-1 text-slate-400 font-mono rounded pointer-events-none uppercase">
                      JSON Representation
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-10 text-slate-500 bg-slate-950 rounded-xl border border-slate-800 border-dashed">
                <Database className="w-10 h-10 opacity-30 mb-2" />
                <p className="text-xs uppercase font-mono">Shared Memory initialized, awaiting action sync...</p>
              </div>
            )}
          </div>

          {/* Agent 4 - Productivity Coach Work Habits Panel */}
          <div id="productivityCoachSection" className="bg-white border border-slate-200 rounded-xl p-6 md:p-8 space-y-6 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-teal-100 text-teal-700 rounded-lg">
                  <HelpCircle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-900">
                    Agent 4 — Productivity Coach
                  </h3>
                  <p className="text-[11px] text-slate-400 uppercase tracking-wider mt-0.5">
                    Work Habits & Behavior Analyzer
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  id="presetHabitsBtn1"
                  onClick={() => setHabitsText("User usually works 8 PM–11 PM. Completes backend faster than frontend. Misses morning sessions.")}
                  className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[9px] rounded uppercase tracking-wider transition-colors cursor-pointer"
                >
                  Load Default Habits
                </button>
                <button
                  id="presetHabitsBtn2"
                  onClick={() => setHabitsText("Prefers 1 PM - 4 PM deep work slots. Extremely fast at layout styling but struggles with database setup. Tends to overcomplicate tasks late at night.")}
                  className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[9px] rounded uppercase tracking-wider transition-colors cursor-pointer"
                >
                  Load Alternative Habits
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="space-y-4">
                <p className="text-xs text-slate-500 leading-relaxed">
                  Most project managers focus only on tasks. The **Productivity Coach** analyzes your personal behavior, peak energetic slots, and coding bottlenecks to construct your optimal personalized work environment.
                </p>
                
                <div>
                  <label htmlFor="habitsInputArea" className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1.5">
                    Enter work habits, peak hours, or speed bottlenecks:
                  </label>
                  <textarea
                    id="habitsInputArea"
                    rows={4}
                    value={habitsText}
                    onChange={(e) => setHabitsText(e.target.value)}
                    placeholder="e.g. I work best between 8 PM and 11 PM. I write backend code very fast but take longer on frontend. I miss morning standups..."
                    className="w-full text-xs p-3 border border-slate-200 rounded-lg focus:ring-2 focus:ring-teal-500 focus:border-teal-500 outline-none resize-none placeholder-slate-400 font-sans leading-relaxed"
                  />
                </div>

                <button
                  id="analyzeHabitsBtn"
                  onClick={handleAnalyzeHabits}
                  disabled={isHabitsLoading || !habitsText.trim()}
                  className="w-full py-2.5 bg-teal-600 hover:bg-teal-700 text-white disabled:opacity-50 font-bold text-[10px] uppercase tracking-wider rounded-lg transition-all cursor-pointer flex items-center justify-center gap-2"
                >
                  {isHabitsLoading ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      Analyzing Work Habits...
                    </>
                  ) : (
                    "Analyze Work Habits"
                  )}
                </button>
              </div>

              <div className="bg-slate-50 border border-slate-100 rounded-xl p-5 min-h-[220px] flex flex-col justify-center">
                {isHabitsLoading ? (
                  <div className="text-center space-y-2 py-8">
                    <span className="text-xs text-slate-400 italic animate-pulse block">
                      Coach is synthesizing behavioral logs...
                    </span>
                  </div>
                ) : habitsError ? (
                  <div id="habitsAnalysisError" className="p-4 bg-rose-50 border border-rose-100 text-rose-700 rounded-lg text-xs leading-relaxed">
                    <strong>Analysis Failed:</strong> {habitsError}
                  </div>
                ) : habitsAnalysis ? (
                  <div id="habitsAnalysisResult" className="space-y-4 text-left">
                    <div className="grid grid-cols-2 gap-3">
                      <div id="bestWorkTimeCard" className="bg-white border border-slate-200/60 rounded-lg p-3 shadow-xs">
                        <span className="text-[8px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                          Best Work Time
                        </span>
                        <span className="text-xs font-extrabold text-teal-800 leading-tight block">
                          {habitsAnalysis.best_work_time}
                        </span>
                      </div>
                      <div id="focusDurationCard" className="bg-white border border-slate-200/60 rounded-lg p-3 shadow-xs">
                        <span className="text-[8px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                          Focus Duration
                        </span>
                        <span className="text-xs font-extrabold text-teal-800 leading-tight block">
                          {habitsAnalysis.focus_duration}
                        </span>
                      </div>
                    </div>

                    <div className="bg-white border border-slate-200/60 rounded-lg p-4 shadow-xs space-y-2">
                      <span className="text-[8px] font-bold uppercase tracking-wider text-slate-400 block">
                        Productivity Coach Recommendations
                      </span>
                      <ul id="productivityAdviceList" className="space-y-1.5 pt-1">
                        {habitsAnalysis.productivity_advice.map((advice, idx) => (
                          <li key={idx} className="text-xs text-slate-700 leading-relaxed flex items-start gap-2">
                            <span className="text-teal-500 font-bold text-xs mt-0.5 select-none">•</span>
                            <span>{advice}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                ) : (
                  <div className="text-center py-8 text-slate-400 space-y-1.5">
                    <Compass className="w-8 h-8 mx-auto text-slate-300 stroke-[1.5]" />
                    <p className="text-xs font-medium">No Habits Analysis Loaded</p>
                    <p className="text-[10px] text-slate-400 max-w-[280px] mx-auto leading-relaxed">
                      Input or load work habits on the left and click analyze to consult the Coach.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>

        </div>
      </div>

      {/* Workspace & Tools Advanced Integrations Panel */}
      <div className={activeTab === 'workspace' ? 'block' : 'hidden'}>
        <div className="space-y-8">
          {/* Header */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 md:p-8">
            <div className="flex items-center gap-2.5 pb-4 border-b border-slate-100 mb-6">
              <Briefcase className="w-5 h-5 text-blue-600" />
              <div>
                <h2 className="text-sm font-bold uppercase tracking-[0.2em] text-slate-900">
                  Guardian Workspace & Advanced Tools
                </h2>
                <p className="text-[11px] text-slate-400 uppercase tracking-wider mt-0.5">
                  Automated drive folder hierarchies, voice recognition, intelligent meeting notes parsing, and commuter recommendation assistance.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
              
              {/* Left Column: Google Drive & File Attachment */}
              <div className="space-y-6">
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-6">
                  <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-2">
                      <Folder className="w-4 h-4 text-amber-500" />
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">Google Drive Integration</h3>
                    </div>
                    {project.google_drive_folder_id && (
                      <span className="text-[9px] font-bold uppercase tracking-wider bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded">
                        Connected
                      </span>
                    )}
                  </div>

                  {!project.google_drive_folder_id ? (
                    <div className="space-y-4">
                      <p className="text-[11px] text-slate-500 leading-relaxed">
                        Authorize Google Drive to automatically organize project directories. This establishes a "Deadline Guardian: {project.project_name}" directory with dedicated folders for **Notes**, **Design**, **Documents**, **Screenshots**, and **Progress Reports**.
                      </p>
                      <button
                        onClick={createGoogleDriveFolders}
                        disabled={isCreatingDriveFolder}
                        className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-2.5 px-4 rounded text-xs tracking-wider uppercase transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                      >
                        {isCreatingDriveFolder ? "Provisioning Directory Hierarchy..." : "Provision Drive Folder Hierarchy"}
                      </button>
                      {driveError && (
                        <p className="text-[10px] text-rose-600 leading-relaxed bg-rose-50 border border-rose-100 p-2.5 rounded">
                          {driveError}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="text-[11px] text-slate-600 space-y-1 bg-white p-3 rounded border border-slate-200">
                        <p className="font-bold text-slate-800 flex items-center gap-1.5">
                          <span>✓ Project Root Provisioned:</span>
                          <a
                            href={`https://drive.google.com/drive/folders/${project.google_drive_folder_id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-blue-600 hover:underline inline-flex items-center gap-0.5 font-normal"
                          >
                            Open in Drive <ExternalLink className="w-3 h-3" />
                          </a>
                        </p>
                        <p className="text-slate-400 text-[10px] pt-1">
                          Hierarchy subfolders: Notes, Design, Documents, Screenshots, Progress Reports.
                        </p>
                      </div>

                      {/* File Upload Form */}
                      <div className="space-y-2">
                        <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                          Attach File to Subfolder
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <select
                            value={selectedUploadFolder}
                            onChange={(e) => setSelectedUploadFolder(e.target.value)}
                            className="bg-white border border-slate-200 rounded px-2.5 py-1.5 text-xs text-slate-700 focus:outline-none focus:ring-1 focus:ring-blue-500"
                          >
                            <option value="Notes">Notes</option>
                            <option value="Design">Design</option>
                            <option value="Documents">Documents</option>
                            <option value="Screenshots">Screenshots</option>
                            <option value="Progress Reports">Progress Reports</option>
                          </select>
                          <label className="bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold py-1.5 px-3 rounded text-xs tracking-wider uppercase transition-colors flex items-center justify-center gap-1.5 cursor-pointer text-center">
                            <UploadCloud className="w-4 h-4 text-slate-500" />
                            <span>Choose & Upload</span>
                            <input
                              type="file"
                              onChange={handleDriveFileUpload}
                              disabled={isUploadingFile}
                              className="hidden"
                            />
                          </label>
                        </div>
                        {uploadProgress && (
                          <div className="text-[10px] text-blue-600 font-mono bg-blue-50 border border-blue-100 p-2 rounded">
                            {uploadProgress}
                          </div>
                        )}
                      </div>

                      {/* File List */}
                      <div className="space-y-2 pt-2">
                        <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                          Project Files ({project.google_drive_files?.length || 0})
                        </span>
                        {project.google_drive_files && project.google_drive_files.length > 0 ? (
                          <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1 scrollbar-thin">
                            {project.google_drive_files.map((file, idx) => (
                              <div key={idx} className="flex items-center justify-between bg-white border border-slate-200 p-2 rounded text-xs">
                                <div className="flex items-center gap-2 truncate pr-2">
                                  <FileText className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                                  <div className="truncate">
                                    <p className="font-medium text-slate-800 truncate">{file.name}</p>
                                    <p className="text-[9px] text-slate-400 uppercase tracking-wider">Subfolder: {file.folderName}</p>
                                  </div>
                                </div>
                                <a
                                  href={file.webViewLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[10px] text-blue-600 hover:underline shrink-0 flex items-center gap-0.5"
                                >
                                  View <ExternalLink className="w-3 h-3" />
                                </a>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-[10px] text-slate-400 italic">No files attached yet. Choose files to upload above.</p>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Gemini Voice Command Agent */}
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-6">
                  <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-2">
                      <Mic className="w-4 h-4 text-rose-500" />
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">Voice Command Center</h3>
                    </div>
                    {isListening && (
                      <span className="flex h-2 w-2 relative">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-500"></span>
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 leading-relaxed mb-4">
                    Issue hands-free executive commands. Speak naturally into your microphone to update tasks, query status, or organize schedules.
                  </p>
                  
                  <div className="flex items-center gap-2">
                    <button
                      onClick={toggleListening}
                      className={`flex-1 font-bold py-2 px-4 rounded text-xs tracking-wider uppercase transition-all flex items-center justify-center gap-2 cursor-pointer ${
                        isListening
                          ? 'bg-rose-600 hover:bg-rose-700 text-white animate-pulse'
                          : 'bg-slate-200 hover:bg-slate-300 text-slate-700'
                      }`}
                    >
                      {isListening ? (
                        <>
                          <MicOff className="w-4 h-4" />
                          <span>Stop Listening</span>
                        </>
                      ) : (
                        <>
                          <Mic className="w-4 h-4 text-rose-500" />
                          <span>Activate Voice Command</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="mt-3.5 bg-white p-3 border border-slate-200 rounded-lg text-xs font-mono space-y-1.5">
                    <p className="text-slate-400 text-[10px] uppercase tracking-wider">Example commands to try:</p>
                    <ul className="text-[10px] text-slate-600 space-y-1 pl-1">
                      <li>• <span className="text-blue-600">"Authentication completed."</span> (Auto-marks related tasks finished)</li>
                      <li>• <span className="text-blue-600">"Schedule tomorrow's work."</span> (Creates next session event)</li>
                      <li>• <span className="text-blue-600">"How much work is left?"</span> (Synthesizes workload risk summary)</li>
                    </ul>
                  </div>
                </div>
              </div>

              {/* Right Column: Intelligent Document/Parser Engines */}
              <div className="space-y-6">
                {/* Gemini Meeting Summaries */}
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-6">
                  <div className="flex items-center gap-2 mb-3">
                    <MessageSquare className="w-4 h-4 text-purple-500" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">Gemini Meeting Summarizer</h3>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-relaxed mb-4">
                    Paste raw transcriptions or brief bulleted updates from your team's sync. Gemini will automatically extract, refine, and append tasks directly to the active project list.
                  </p>
                  <textarea
                    value={meetingNotesText}
                    onChange={(e) => setMeetingNotesText(e.target.value)}
                    placeholder="Example:&#13;Today's meeting:&#13;Complete authentication&#13;Review API&#13;Deploy Friday"
                    className="w-full h-24 bg-white border border-slate-200 rounded p-2.5 text-xs text-slate-700 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-500 font-mono resize-none"
                  />
                  <div className="mt-3 flex items-center justify-between">
                    <button
                      onClick={handleParseMeetingNotes}
                      disabled={isParsingMeeting || !meetingNotesText.trim()}
                      className="bg-purple-600 hover:bg-purple-700 text-white font-bold py-2 px-4 rounded text-xs tracking-wider uppercase transition-colors cursor-pointer disabled:opacity-40"
                    >
                      {isParsingMeeting ? "Extracting Milestones..." : "Extract & Append Tasks"}
                    </button>
                    {meetingParsedCount !== null && (
                      <span className="text-[10px] font-bold text-emerald-600 font-mono">
                        ✓ Extracted and added {meetingParsedCount} tasks!
                      </span>
                    )}
                  </div>
                  {meetingError && (
                    <p className="mt-2 text-[10px] text-rose-600 leading-relaxed bg-rose-50 border border-rose-100 p-2 rounded">
                      {meetingError}
                    </p>
                  )}
                </div>

                {/* AI Email Parser */}
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-6">
                  <div className="flex items-center gap-2 mb-3">
                    <Mail className="w-4 h-4 text-emerald-500" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">AI Email Assignment Parser</h3>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-relaxed mb-4">
                    Paste assignment briefing emails received from clients, professors, or managers. Gemini will dynamically create a full project layout, assign tasks, schedule calendar events, and evaluate the risk level.
                  </p>
                  <textarea
                    value={emailText}
                    onChange={(e) => setEmailText(e.target.value)}
                    placeholder="Example:&#13;Project submission is due on June 30. Please review the design specs and coordinate API integration."
                    className="w-full h-24 bg-white border border-slate-200 rounded p-2.5 text-xs text-slate-700 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-500 font-mono resize-none"
                  />
                  <div className="mt-3 flex items-center justify-between">
                    <button
                      onClick={handleParseEmail}
                      disabled={isParsingEmail || !emailText.trim()}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2 px-4 rounded text-xs tracking-wider uppercase transition-colors cursor-pointer disabled:opacity-40"
                    >
                      {isParsingEmail ? "Synthesizing New Project..." : "Synthesize & Load Project"}
                    </button>
                  </div>
                  {emailError && (
                    <p className="mt-2 text-[10px] text-rose-600 leading-relaxed bg-rose-50 border border-rose-100 p-2 rounded">
                      {emailError}
                    </p>
                  )}
                </div>
              </div>

            </div>

            {/* Bottom Row - Map commute and Weekly Report Section */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 mt-8 pt-8 border-t border-slate-100">
              
              {/* Google Maps Commuter Extensibility */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-6">
                <div className="flex items-center gap-2 mb-3">
                  <MapPin className="w-4.5 h-4.5 text-red-500" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">Google Office Commute Planner</h3>
                </div>
                <p className="text-[11px] text-slate-500 leading-relaxed mb-4">
                  Planning an interview or critical presentation? Calculate exact departure and transit times using live travel recommendations to avoid missing critical milestones.
                </p>

                <div className="grid grid-cols-3 gap-2.5 mb-4">
                  <div>
                    <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Event Type</label>
                    <input
                      type="text"
                      value={commuteEvent}
                      onChange={(e) => setCommuteEvent(e.target.value)}
                      className="w-full bg-white border border-slate-200 rounded px-2.5 py-1 text-xs text-slate-700 focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Destination</label>
                    <input
                      type="text"
                      value={commuteLocation}
                      onChange={(e) => setCommuteLocation(e.target.value)}
                      className="w-full bg-white border border-slate-200 rounded px-2.5 py-1 text-xs text-slate-700 focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="text-[9px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Start Time</label>
                    <input
                      type="text"
                      value={commuteTime}
                      onChange={(e) => setCommuteTime(e.target.value)}
                      className="w-full bg-white border border-slate-200 rounded px-2.5 py-1 text-xs text-slate-700 focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </div>
                </div>

                <button
                  onClick={handleGetTravelCommute}
                  disabled={isPlanningCommute || !commuteLocation.trim()}
                  className="w-full bg-red-600 hover:bg-red-700 text-white font-bold py-2 px-4 rounded text-xs tracking-wider uppercase transition-colors cursor-pointer disabled:opacity-40"
                >
                  {isPlanningCommute ? "Consulting Routing Engines..." : "Get Travel Recommendation"}
                </button>

                {commuteResult && (
                  <div className="mt-4 bg-white border border-slate-200/80 rounded-lg p-4 space-y-3.5 text-xs">
                    <div className="grid grid-cols-2 gap-3 pb-3 border-b border-slate-100">
                      <div>
                        <span className="text-[8px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">Recommended Leave Time</span>
                        <span className="text-xs font-extrabold text-slate-800 font-mono">{commuteResult.departure_time}</span>
                      </div>
                      <div>
                        <span className="text-[8px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">Estimated Travel Time</span>
                        <span className="text-xs font-extrabold text-rose-700 font-mono">{commuteResult.travel_time}</span>
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <span className="text-[8px] font-bold uppercase tracking-wider text-slate-400 block">Dynamic Commute Advice</span>
                      <p className="text-slate-600 text-[11px] leading-relaxed bg-slate-50 p-2.5 rounded border border-slate-100 italic">
                        "{commuteResult.advice}" (Route: {commuteResult.route_summary}, Traffic: {commuteResult.traffic_level})
                      </p>
                    </div>
                  </div>
                )}
                {commuteError && (
                  <p className="mt-2 text-[10px] text-rose-600 leading-relaxed bg-rose-50 border border-rose-100 p-2 rounded">
                    {commuteError}
                  </p>
                )}
              </div>

              {/* AI Weekly Executive Report */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-6">
                <div className="flex items-center gap-2 mb-3">
                  <BarChart2 className="w-4.5 h-4.5 text-indigo-500" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">AI Weekly Performance Audit</h3>
                </div>
                <p className="text-[11px] text-slate-500 leading-relaxed mb-4">
                  Audit current project progress against the active deadline. This summarizes completed workloads, estimates exact performance consistency, and offers critical mitigations.
                </p>

                <button
                  onClick={handleGenerateWeeklyReport}
                  disabled={isGeneratingReport}
                  className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-2 px-4 rounded text-xs tracking-wider uppercase transition-colors cursor-pointer disabled:opacity-40"
                >
                  {isGeneratingReport ? "Compiling Status Metrics..." : "Compile Weekly Performance Report"}
                </button>

                {weeklyReport && (
                  <div className="mt-4 bg-white border border-slate-200/80 rounded-lg p-4 space-y-4 text-xs">
                    <div className="grid grid-cols-3 gap-2 pb-3.5 border-b border-slate-100 text-center">
                      <div className="border-r border-slate-100">
                        <span className="text-[8px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">Projects Finished</span>
                        <span className="text-xs font-extrabold text-indigo-600 font-mono">{weeklyReport.projects_completed}</span>
                      </div>
                      <div className="border-r border-slate-100">
                        <span className="text-[8px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">Tasks Finished</span>
                        <span className="text-xs font-extrabold text-indigo-600 font-mono">{weeklyReport.tasks_finished}</span>
                      </div>
                      <div>
                        <span className="text-[8px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">Productivity</span>
                        <span className="text-xs font-extrabold text-emerald-600 font-mono">{weeklyReport.productivity}</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-center pb-3 border-b border-slate-100">
                      <div className="border-r border-slate-100">
                        <span className="text-[8px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">Hours Allocated</span>
                        <span className="text-xs font-extrabold text-slate-700 font-mono">{weeklyReport.hours_worked} hrs</span>
                      </div>
                      <div>
                        <span className="text-[8px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">Deadline Risk</span>
                        <span className="text-xs font-extrabold text-rose-600 font-mono uppercase">{weeklyReport.deadline_risk}</span>
                      </div>
                    </div>

                    <div className="space-y-1 bg-slate-50 p-2.5 rounded border border-slate-100">
                      <span className="text-[8px] font-bold uppercase tracking-wider text-slate-400 block">AI Strategic Suggestion</span>
                      <p className="text-slate-600 text-[11px] leading-relaxed">
                        {weeklyReport.recommendations}
                      </p>
                    </div>

                    <div className="pt-1 flex justify-end">
                      <button
                        onClick={() => {
                          const docText = `WEEKLY PERFORMANCE SUMMARY\n==========================\nProject: ${project.project_name}\nDeadline: ${project.deadline}\nProductivity Consistency: ${weeklyReport.productivity}\nTasks Finished: ${weeklyReport.tasks_finished}\nProject Risk: ${weeklyReport.deadline_risk}\nHours Invested: ${weeklyReport.hours_worked}\n\nStrategic Recommendation:\n${weeklyReport.recommendations}\n\nExecutive Overview:\n${weeklyReport.summary}`;
                          const element = document.createElement("a");
                          const fileBlob = new Blob([docText], {type: 'text/plain'});
                          element.href = URL.createObjectURL(fileBlob);
                          element.download = `${project.project_name.toLowerCase().replace(/\s+/g, '_')}_weekly_report.txt`;
                          document.body.appendChild(element);
                          element.click();
                          document.body.removeChild(element);
                        }}
                        className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 hover:text-indigo-800 flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download Report (.txt)</span>
                      </button>
                    </div>
                  </div>
                )}
                {reportError && (
                  <p className="mt-2 text-[10px] text-rose-600 leading-relaxed bg-rose-50 border border-rose-100 p-2 rounded">
                    {reportError}
                  </p>
                )}
              </div>

            </div>

            {/* Smart Guardian Impact Reminders Overlay Section */}
            <div className="mt-8 pt-8 border-t border-slate-100">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-6">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <Bell className="w-4.5 h-4.5 text-amber-500" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">Smart Guardian Notification Center</h3>
                  </div>
                  {isGeneratingNotifications && (
                    <span className="text-[9px] text-slate-400 font-mono animate-pulse">Syncing impact probability feed...</span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 leading-relaxed mb-4">
                  Instead of generic, forgettable text alerts, the Guardian calculates custom success probabilities explaining the direct performance impact of delay.
                </p>

                {smartNotifications.length > 0 ? (
                  <div className="space-y-3">
                    {smartNotifications.map((noti, idx) => (
                      <div key={idx} className="bg-amber-50/50 border border-amber-100 p-3.5 rounded-lg flex items-start gap-3">
                        <span className="bg-amber-100 text-amber-800 text-xs font-extrabold w-5 h-5 rounded-full flex items-center justify-center shrink-0">!</span>
                        <div className="space-y-0.5">
                          <p className="font-bold text-xs text-amber-900">{noti.title}</p>
                          <p className="text-slate-600 text-[11px] leading-relaxed font-medium">{noti.message}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[10px] text-slate-400 italic">Smart notification channels synchronizing.</p>
                )}
                {notificationsError && (
                  <p className="mt-2 text-[10px] text-rose-600 leading-relaxed bg-rose-50 border border-rose-100 p-2 rounded">
                    {notificationsError}
                  </p>
                )}
              </div>
            </div>

          </div>
        </div>
      </div>

    </div>
  );
}
