export interface Task {
  id: string;
  task: string;
  priority: 'High' | 'Medium' | 'Low' | string;
  estimated_hours: number;
  completed: boolean;
}

export interface DailyWorkSession {
  date: string; // YYYY-MM-DD
  task: string;
  start_time: string; // HH:MM (24h format)
  end_time: string; // HH:MM (24h format)
  conflict_warning?: string;
  synced?: boolean;
  event_id?: string;
}

export interface ProjectPlan {
  id: string;
  project_name: string;
  deadline: string;
  tasks: Task[];
  risk_level: 'Low' | 'Medium' | 'High' | 'Critical' | string;
  daily_plan: string;
  created_at: string;
  daily_hours_allocated?: number;
  total_hours?: number;
  completed_hours?: number;
  timeline_health?: 'On Track' | 'At Risk' | 'Behind Schedule';
  workload_hours?: string;
  last_opened_at?: string;
  agent_logs?: { agent: string; message: string }[];
  daily_work_sessions?: DailyWorkSession[];
  google_drive_folder_id?: string;
  google_drive_subfolders?: Record<string, string>;
  google_drive_files?: { id: string; name: string; folderName: string; webViewLink?: string }[];
}

export interface GuardianStats {
  totalProjects: number;
  completedTasks: number;
  pendingTasks: number;
  averageRisk: string;
}
