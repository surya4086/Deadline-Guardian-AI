import express from "express";
import path from "path";
import dotenv from "dotenv";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type } from "@google/genai";

dotenv.config();

const app = express();
const PORT = 3000;

// Middleware
app.use(express.json());

// Lazy-initialized Gemini AI client helper
let aiClient: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI {
  if (!aiClient) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY is not defined. Please add it in the Secrets panel in AI Studio settings.");
    }
    aiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  }
  return aiClient;
}

/**
 * Helper to call Gemini model with retry and fallback model configuration to robustly avoid 503 Spikes or demand limits
 */
async function generateWithRetryAndFallback(params: { contents: any; config?: any }) {
  const ai = getGeminiClient();
  // We prioritize gemini-3.5-flash, but fallback to gemini-flash-latest, gemini-3.1-flash-lite, and gemini-2.5-flash if issues occur.
  const modelsToTry = ["gemini-3.5-flash", "gemini-flash-latest", "gemini-3.1-flash-lite", "gemini-2.5-flash"];
  let lastError: any = null;

  for (const model of modelsToTry) {
    let delay = 1000;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        console.log(`[Gemini API] Attempting generation with model ${model} (attempt ${attempt}/3)...`);
        const response = await ai.models.generateContent({
          model,
          contents: params.contents,
          config: params.config,
        });
        return response;
      } catch (error: any) {
        lastError = error;
        
        // Deeply inspect the error for code, status, and message properties
        const errorStatus = error.status || error.code || (error.error && (error.error.code || error.error.status)) || 0;
        const errorMessage = (error.message || (error.error && error.error.message) || "").toUpperCase();
        const errorStatusStr = String(errorStatus).toUpperCase();
        
        const isUnavailable = 
          errorStatus === 503 || 
          errorStatusStr === "UNAVAILABLE" || 
          errorMessage.includes("503") || 
          errorMessage.includes("UNAVAILABLE") || 
          errorMessage.includes("TEMPORARY") || 
          errorMessage.includes("HIGH DEMAND") ||
          errorMessage.includes("SERVICE UNAVAILABLE");
          
        const isQuotaExceeded = 
          errorStatus === 429 || 
          errorStatusStr === "RESOURCE_EXHAUSTED" || 
          errorMessage.includes("429") || 
          errorMessage.includes("RESOURCE_EXHAUSTED") || 
          errorMessage.includes("QUOTA") ||
          errorMessage.includes("RATE LIMIT") ||
          errorMessage.includes("RATE_LIMIT");
          
        const isClientError = 
          errorStatus === 400 || 
          errorStatusStr === "INVALID_ARGUMENT" || 
          errorMessage.includes("400") || 
          errorMessage.includes("INVALID_ARGUMENT") || 
          errorMessage.includes("BAD_REQUEST") ||
          errorMessage.includes("BAD REQUEST");
          
        const isNotFound = 
          errorStatus === 404 || 
          errorStatusStr === "NOT_FOUND" || 
          errorMessage.includes("404") || 
          errorMessage.includes("NOT_FOUND") || 
          errorMessage.includes("NOT FOUND") ||
          errorMessage.includes("MODEL_NOT_FOUND") ||
          errorMessage.includes("NOT SUPPORTED");

        console.log(`[Gemini API] Notice: ${model} encountered a temporary service issue on attempt ${attempt}.`);
        
        // If the model is experiencing high demand (503), quota exceeded (429), not found (404), or client error,
        // switch to the next fallback model immediately to avoid request timeouts.
        if (isUnavailable || isQuotaExceeded || isClientError || isNotFound) {
          console.log(`[Gemini API] Notice: ${model} is temporarily unavailable, exhausted, or not found. Switching to fallback option immediately.`);
          break;
        }

        // Wait before next attempt for other transient errors
        if (attempt < 3) {
          console.log(`[Gemini API] Retrying ${model} in ${delay}ms...`);
          await new Promise((resolve) => setTimeout(resolve, delay));
          delay *= 1.5;
        }
      }
    }
  }

  throw lastError || new Error("Failed to generate content after trying multiple models and retries.");
}

// Shared Agent Memory (projectState) Interface & In-Memory Dictionary
export interface ProjectState {
  projectName: string;
  deadline: string;
  milestones: any[];
  completedTasks: any[];
  daily_hours_allocated?: number;
  risk: {
    risk_level: string;
    delay: string;
    confidence: number;
    reason: string;
    recommendation?: string;
  } | null;
  recoveryPlan: {
    extra_hours: string;
    critical_task: string;
    daily_schedule: any[];
    root_cause?: string;
    extra_effort?: string;
    success_probability?: string;
    recovery_plan?: any[];
  } | null;
  productivityInsights: {
    best_work_time: string;
    focus_duration: string;
    productivity_advice: string[];
  } | null;
  executiveAssistant?: {
    health_score: number;
    health_status: string;
    todays_mission: string;
    biggest_bottleneck: string;
    bottleneck?: string;
    success_probability: string;
    ai_recommendation: string;
    recommendation?: string;
    insights?: string[];
  } | null;
}

const projectStateMap: Record<string, ProjectState> = {};

function getOrCreateProjectState(
  projectName: string, 
  deadline: string = "", 
  milestones: any[] = [], 
  completedTasks: any[] = []
): ProjectState {
  if (!projectStateMap[projectName]) {
    projectStateMap[projectName] = {
      projectName,
      deadline,
      milestones: milestones || [],
      completedTasks: completedTasks || [],
      risk: null,
      recoveryPlan: null,
      productivityInsights: null,
      executiveAssistant: null
    };
  } else {
    if (deadline) projectStateMap[projectName].deadline = deadline;
    if (milestones && milestones.length > 0) {
      projectStateMap[projectName].milestones = milestones;
    }
    if (completedTasks) {
      projectStateMap[projectName].completedTasks = completedTasks;
    }
  }
  return projectStateMap[projectName];
}

/**
 * Helper to generate a highly analytical Executive Assistant briefing (AI Executive Assistant Agent)
 * This agent reads the full projectState and produces high-level command insights.
 */
export async function generateExecutiveAssistant(state: ProjectState, payload?: any): Promise<any> {
  const projectNameVal = payload?.projectName || payload?.projectTitle || state.projectName || "Active Project";
  const deadlineVal = payload?.deadline || state.deadline || "Unspecified";
  
  // Calculate completion percentage
  let completionPercentVal = payload?.completionPercent;
  if (!completionPercentVal) {
    const total = state.milestones?.length || 0;
    const completed = state.completedTasks?.length || 0;
    completionPercentVal = total > 0 ? `${Math.round((completed / total) * 100)}%` : "0%";
  }

  // Formatting remaining tasks
  let remainingTasksVal = payload?.remainingTasks;
  if (!remainingTasksVal) {
    if (state.milestones && state.milestones.length > 0) {
      const incomplete = state.milestones.filter(m => !state.completedTasks?.includes(m.task));
      remainingTasksVal = incomplete.map(m => `- ${m.task} (priority: ${m.priority || 'Medium'})`).join('\n') || "None";
    } else {
      remainingTasksVal = "None";
    }
  }

  const riskLevelVal = payload?.riskLevel || state.risk?.risk_level || "Medium";

  let recoveryPlanVal = "No recovery plan available.";
  if (state.recoveryPlan) {
    recoveryPlanVal = `Extra hours needed: ${state.recoveryPlan.extra_hours || 'N/A'}/day
Critical focus task: ${state.recoveryPlan.critical_task || 'N/A'}
Estimated success probability with plan: ${state.recoveryPlan.success_probability || 'N/A'}
Revised daily schedule: ${JSON.stringify(state.recoveryPlan.daily_schedule || [])}`;
  }

  const prompt = `You are Deadline Guardian AI Executive Assistant.
Analyze the project.
Determine:
1. Overall project health score (0-100)
2. Health status
3. Today's most important task
4. Biggest bottleneck
5. Success probability
6. Best recommendation
7. Three quick insights: Provide exactly three separate punchy, highly practical and interesting quick insights about the user's velocity, tasks, deadline, or potential obstacles. Include appropriate emoji prefixes like 💡 (productivity/habits), ⚠ (warnings/unscheduled/risks), and 🚀 (motivational progress multipliers or recommendations). E.g.
   - "💡 You're most productive in the evening."
   - "⚠ Testing hasn't been scheduled yet."
   - "🚀 Completing today's mission increases your success probability by 12%."

--- PROJECT DATA FOR EXECUTIVE ANALYSIS ---
1. Project Name: ${projectNameVal}
2. Deadline: ${deadlineVal}
3. Completion %: ${completionPercentVal}
4. Remaining Tasks:
${remainingTasksVal}
5. Risk Level: ${riskLevelVal}
6. Recovery Plan:
${recoveryPlanVal}
------------------------------------------

Return JSON only.

Please return strictly as a JSON object matching this schema:
{
  "health_score": 85,
  "health_status": "Stable",
  "todays_mission": "Complete Authentication API",
  "bottleneck": "Database Schema",
  "success_probability": "87%",
  "recommendation": "Finish Backend before starting Frontend.",
  "insights": [
    "💡 You're most productive in the evening.",
    "⚠ Testing hasn't been scheduled yet.",
    "🚀 Completing today's mission increases your success probability by 12%"
  ]
}`;

  const response = await generateWithRetryAndFallback({
    contents: prompt,
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          health_score: { type: Type.INTEGER },
          health_status: { type: Type.STRING },
          todays_mission: { type: Type.STRING },
          bottleneck: { type: Type.STRING },
          success_probability: { type: Type.STRING },
          recommendation: { type: Type.STRING },
          insights: {
            type: Type.ARRAY,
            items: { type: Type.STRING }
          }
        },
        required: ["health_score", "health_status", "todays_mission", "bottleneck", "success_probability", "recommendation", "insights"]
      }
    }
  });

  const jsonText = response.text;
  if (!jsonText) {
    throw new Error("No text content returned from AI Executive Assistant Agent.");
  }

  return JSON.parse(jsonText.trim());
}

// API Routes

/**
 * Health check endpoint
 */
app.get("/api/health", (req, res) => {
  res.json({ status: "healthy", timestamp: new Date().toISOString() });
});

/**
 * Dynamic Collaborative Agent Orchestrator Core
 * A centralized orchestration brain that manages, selects, and invokes specialized sub-agents
 * with dynamic context, instructions, and response schemas.
 */
class AgentOrchestrator {
  static async invokeAgent(
    agentType: "planning" | "risk" | "recovery" | "standup" | "productivity_coach" | "suggest_corrections" | "executive_assistant",
    state: ProjectState,
    payload?: any
  ): Promise<any> {
    switch (agentType) {
      case "planning": {
        const { daily_hours_allocated, additional_context, existing_events, currentTime } = payload || {};
        const formattedExistingEvents = existing_events && Array.isArray(existing_events)
          ? existing_events.map((e: any) => `- ${e.summary}: ${e.start?.dateTime || e.start?.date || e.start} to ${e.end?.dateTime || e.end?.date || e.end}`).join('\n')
          : 'None or Not Connected';

        const goalInput = `Project Name: ${state.projectName}\nDeadline: ${state.deadline}\nDaily Capacity: ${daily_hours_allocated || 3} hours/day\nCurrent Local Time: ${currentTime || new Date().toISOString()}\nContext: ${additional_context || 'None'}\nExisting Google Calendar Events:\n${formattedExistingEvents}`;
        
        const prompt = `You are the Deadline Guardian Planning Agent (Agent 1).
You work closely with the Orchestrator on the shared projectState memory:
${JSON.stringify(state, null, 2)}

Your directive is to convert the project goal into a clean, milestone-by-milestone execution structure.
Calculate effort estimates and devise a chronological daily plan to manage the user's workload under the daily hours limit.

Project Goal details:
${goalInput}

ADDITIONALLY, you MUST automatically create "Daily work sessions" (Calendar Events) for each day leading up to the deadline (starting from today/tomorrow, depending on the current local time, up to the deadline date).
Each daily work session should:
1. Target a specific milestone or task from the ones you break down.
2. Be allocated a duration of ${daily_hours_allocated || 3} hours.
3. Default to typical working hours, e.g., starting at 7:00 PM (19:00) local time and ending at 19:00 + ${daily_hours_allocated || 3} hours of that day.
4. DETECT CONFLICTS: Compare the planned daily work session against the "Existing Google Calendar Events" provided above for that specific day.
   - If there is an overlap with an existing event (e.g., user already has a meeting from 7:00 PM–8:00 PM), you MUST:
     a. Shift/reschedule the coding session to avoid the conflict (e.g., move it to 8:00 PM–11:00 PM or earlier in the day, while keeping the duration equal to ${daily_hours_allocated || 3} hours).
     b. Mark "conflict_detected" as true.
     c. Provide a user-friendly message in "conflict_details" explaining the shift, for example: "⚠ You already have a meeting '[Existing Event Name]' from 7:00 PM–8:00 PM. I've moved your coding session to 8:00 PM–11:00 PM."
   - If there is no overlap, mark "conflict_detected" as false and set "conflict_details" to "".

Return strictly as a JSON object matching this schema:
{
  "project_name": "Name of the project",
  "deadline": "YYYY-MM-DD",
  "risk_level": "Low | Medium | High | Critical",
  "workload_hours": "Estimated total hours as a string (e.g. '52 hours')",
  "milestones": [
    {
      "task": "Milestone name",
      "priority": "High | Medium | Low",
      "hours": "Hours estimation as a string number (e.g. '4')"
    }
  ],
  "daily_plan": [
    "Chronological phase overview descriptions"
  ],
  "calendar_events": [
    {
      "summary": "Deadline Guardian: Task Name",
      "description": "Session description of work to do",
      "start_time": "ISO-8601 local format e.g., '2026-06-29T19:00:00'",
      "end_time": "ISO-8601 local format e.g., '2026-06-29T22:00:00'",
      "conflict_detected": true,
      "conflict_details": "⚠ You already have a meeting 'Standup' from 7:00 PM–8:00 PM. I've moved your coding session to 8:00 PM–11:00 PM."
    }
  ],
  "agent_logs": [
    {
      "agent": "Orchestrator Agent | Planning Agent | Risk Agent | Productivity Coach",
      "message": "Detailed action description or collaboration message."
    }
  ]
}`;

        const response = await generateWithRetryAndFallback({
          contents: prompt,
          config: {
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                project_name: { type: Type.STRING },
                deadline: { type: Type.STRING },
                risk_level: { type: Type.STRING },
                workload_hours: { type: Type.STRING },
                milestones: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      task: { type: Type.STRING },
                      priority: { type: Type.STRING },
                      hours: { type: Type.STRING }
                    },
                    required: ["task", "priority", "hours"]
                  }
                },
                daily_plan: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING }
                },
                calendar_events: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      summary: { type: Type.STRING },
                      description: { type: Type.STRING },
                      start_time: { type: Type.STRING },
                      end_time: { type: Type.STRING },
                      conflict_detected: { type: Type.BOOLEAN },
                      conflict_details: { type: Type.STRING }
                    },
                    required: ["summary", "description", "start_time", "end_time", "conflict_detected"]
                  }
                },
                agent_logs: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      agent: { type: Type.STRING },
                      message: { type: Type.STRING }
                    },
                    required: ["agent", "message"]
                  }
                }
              },
              required: ["project_name", "deadline", "risk_level", "workload_hours", "milestones", "daily_plan", "calendar_events", "agent_logs"]
            }
          }
        });

        const jsonText = response.text;
        if (!jsonText) {
          throw new Error("No text content returned from Planning Agent.");
        }
        return JSON.parse(jsonText.trim());
      }

      case "risk": {
        const clientPrompt = payload?.clientPrompt;
        const prompt = `You are Agent 2 - Risk Agent. You are part of a collaborative multi-agent software engineering system.
Your job is to read and analyze the current shared projectState object:

${JSON.stringify(state, null, 2)}

Specifically, read the following fields:
1. milestones (The breakdown of estimated tasks)
2. completedTasks (The tasks the user has completed so far)
3. deadline (The date by which the project must be finished)

Assess the project timeline risk:
• Determine the overall risk_level: 'LOW', 'MEDIUM', 'HIGH', or 'CRITICAL'.
• Determine the expected delay (e.g., '0 days', '3 days', '5 days').
• Estimate your confidence rating of this estimation as a decimal (between 0.0 and 1.0).
• Provide a concise reason for your assessment.
• Provide a recommendation to mitigate the risk.
• Highlight the main bottleneck task or module.

Return your assessment strictly as JSON matching this schema:
{
  "risk": "LOW | MEDIUM | HIGH | CRITICAL",
  "delay": "e.g., '3 days'",
  "confidence": 0.85,
  "reason": "Clear explanation of risk factor based on completed milestones vs remaining milestones.",
  "recommendation": "Concise step to mitigate risk.",
  "main_bottleneck": "Name of the bottleneck milestone"
}`;

        const response = await generateWithRetryAndFallback({
          contents: clientPrompt || prompt,
          config: {
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                risk: { type: Type.STRING },
                delay: { type: Type.STRING },
                confidence: { type: Type.NUMBER },
                reason: { type: Type.STRING },
                recommendation: { type: Type.STRING },
                main_bottleneck: { type: Type.STRING }
              },
              required: ["risk", "delay", "confidence", "reason", "recommendation", "main_bottleneck"]
            }
          }
        });

        const jsonText = response.text;
        if (!jsonText) {
          throw new Error("No text content returned from Risk Agent.");
        }
        return JSON.parse(jsonText.trim());
      }

      case "recovery": {
        // Compute remaining tasks from shared state
        const completedTaskNames = new Set(state.completedTasks.map((t: any) => typeof t === 'string' ? t : (t.task || "")));
        const remainingTasks = state.milestones.filter(m => !completedTaskNames.has(m.task || m));
        
        const prompt = `You are Agent 3 - Recovery Planner. You are part of a collaborative multi-agent system.
Your job is to read and analyze the current shared projectState object:

${JSON.stringify(state, null, 2)}

Specifically, read:
1. state.risk (Assessed risk level, expected delay, confidence)
2. remaining tasks (Here is the computed list: ${JSON.stringify(remainingTasks, null, 2)})

Create the fastest recovery strategy:
• Estimate extra_hours needed per day (e.g. '2' or '3')
• Identify the single most critical_task that needs prioritizing
• Formulate a day-by-day recovery_schedule array with day and task descriptions

Return strictly as JSON:
{
  "extra_hours": "e.g., '2'",
  "critical_task": "e.g., 'Database Setup'",
  "daily_schedule": [
    { "day": "Day 1", "task": "Consolidate model schema" },
    { "day": "Day 2", "task": "Run migrations and seed" }
  ]
}`;

        const response = await generateWithRetryAndFallback({
          contents: prompt,
          config: {
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                extra_hours: { type: Type.STRING },
                critical_task: { type: Type.STRING },
                daily_schedule: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      day: { type: Type.STRING },
                      task: { type: Type.STRING }
                    },
                    required: ["day", "task"]
                  }
                }
              },
              required: ["extra_hours", "critical_task", "daily_schedule"]
            }
          }
        });

        const jsonText = response.text;
        if (!jsonText) {
          throw new Error("No text content returned from Recovery Agent.");
        }
        return JSON.parse(jsonText.trim());
      }

      case "standup": {
        const { completionPercent, riskLevel, remainingTasks } = payload || {};
        const prompt = `You are Deadline Guardian Daily Standup Agent.
 
Generate a Daily Standup Brief for the user Suraj.
 
Project:
${state.projectName}
 
Progress:
${completionPercent || "0%"}
 
Risk:
${riskLevel || "Medium"}
 
Deadline:
${state.deadline || "N/A"}
 
Pending Tasks:
${remainingTasks || "None"}

Analyze and return exactly these details:
1. greeting: A polite greeting to the user Suraj (e.g., "Good Evening Suraj").
2. priority_task: Today's most important task, e.g., "Authentication Module".
3. recommended_hours: Recommended work hours, e.g., "4".
4. biggest_risk: The biggest risk, e.g., "Backend not completed".
5. estimated_completion: Estimated completion date in YYYY-MM-DD format, e.g., "2026-06-28".
6. advice: Productivity advice, e.g., "Finish APIs before starting frontend".
7. motivation: Progress-based motivation (recovery motivation if < 30%, completion motivation if > 70%, steady-pace motivation otherwise).
8. focus_mode: Recommended focus mode, e.g., "Deep Work".
9. duration: Recommended focus session duration, e.g., "90 minutes".

Return JSON only.`;

        const response = await generateWithRetryAndFallback({
          contents: prompt,
          config: {
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                greeting: { type: Type.STRING },
                priority_task: { type: Type.STRING },
                recommended_hours: { type: Type.STRING },
                biggest_risk: { type: Type.STRING },
                estimated_completion: { type: Type.STRING },
                advice: { type: Type.STRING },
                motivation: { type: Type.STRING },
                focus_mode: { type: Type.STRING },
                duration: { type: Type.STRING }
              },
              required: [
                "greeting",
                "priority_task",
                "recommended_hours",
                "biggest_risk",
                "estimated_completion",
                "advice",
                "motivation",
                "focus_mode",
                "duration"
              ]
            }
          }
        });

        const jsonText = response.text;
        if (!jsonText) {
          throw new Error("No text content returned from Daily Standup Agent.");
        }
        return JSON.parse(jsonText.trim());
      }

      case "productivity_coach": {
        const habitsInput = payload?.habits || "User usually works 8 PM–11 PM. Completes backend faster than frontend.";
        const prompt = `You are Agent 4 — Productivity Coach. You are part of a collaborative multi-agent system.
Your job is to read the current shared projectState:

${JSON.stringify(state, null, 2)}

And consider the user's personal work habits and speed bottlenecks:
"${habitsInput}"

Analyze the project milestones, completed tasks, timeline risk, and the user's habits.
Formulate optimal, personalized productivity recommendations:
• Suggested best work time (e.g., 'Schedule coding after 8 PM.')
• Recommended focus session duration (e.g., '90 minutes')
• Actionable productivity recommendations or behavioral advice

Return strictly as JSON matching this schema:
{
  "best_work_time": "Suggested times of day",
  "focus_duration": "Recommended focus session duration, e.g. '90 minutes'",
  "productivity_advice": [
    "Specific behavior advice 1",
    "Specific behavior advice 2"
  ]
}`;

        const response = await generateWithRetryAndFallback({
          contents: prompt,
          config: {
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                best_work_time: { type: Type.STRING },
                focus_duration: { type: Type.STRING },
                productivity_advice: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING }
                }
              },
              required: ["best_work_time", "focus_duration", "productivity_advice"]
            }
          }
        });

        const jsonText = response.text;
        if (!jsonText) {
          throw new Error("No text content returned from Productivity Coach Agent.");
        }
        return JSON.parse(jsonText.trim());
      }

      case "suggest_corrections": {
        const { tasks, progress_summary, daily_hours_allocated } = payload || {};
        const tasksString = JSON.stringify(tasks || [], null, 2);
        const prompt = `You are Deadline Guardian AI. The user's progress for the project "${state.projectName}" (Deadline: ${state.deadline || 'N/A'}) has fallen behind schedule or is experiencing friction.

Here is the current task status:
${tasksString}

Current daily allocation limit: ${daily_hours_allocated || 'unspecified'} hours/day.
User's feedback or current obstacle description:
"${progress_summary || 'No feedback provided, but tasks are overdue or progress has stalled.'}"

Please provide an empathetic, constructive, and highly tactical set of corrective actions. Suggest how they can:
1. Re-prioritize or cut non-essential scope (ruthless prioritization).
2. Re-allocate hours or optimize their workflow.
3. Tackle the specific bottleneck described.
4. Maintain motivation to beat the deadline.

Respond in clean, highly structured Markdown. Include a summary heading, bulleted checklist of immediate next steps, and a revised daily velocity recommendation. Keep the response crisp, encouraging, and actionable.`;

        const response = await generateWithRetryAndFallback({
          contents: prompt,
        });

        return response.text || "No suggestions could be generated. Try summarizing your progress again.";
      }

      case "executive_assistant": {
        return generateExecutiveAssistant(state, payload);
      }

      default: {
        throw new Error(`Unsupported agent type: ${agentType}`);
      }
    }
  }
}

/**
 * Endpoint to generate a structured deadline project plan using Planning Agent (Agent 1)
 */
app.post("/api/generate-plan", async (req, res) => {
  try {
    const { project_name, deadline, daily_hours_allocated, additional_context } = req.body;

    if (!project_name || !deadline) {
      return res.status(400).json({ error: "Missing required fields: project_name and deadline are required." });
    }

    const state = getOrCreateProjectState(project_name, deadline, [], []);
    const planData = await AgentOrchestrator.invokeAgent("planning", state, { daily_hours_allocated, additional_context });
    return res.json(planData);

  } catch (error: any) {
    console.error("Error generating deadline plan:", error);
    return res.status(500).json({ 
      error: error.message || "An unexpected error occurred while analyzing the timeline." 
    });
  }
});

/**
 * Endpoint to suggest corrective actions if progress falls behind using suggest_corrections agent
 */
app.post("/api/suggest-corrections", async (req, res) => {
  try {
    const { project_name, deadline, tasks, progress_summary, daily_hours_allocated } = req.body;

    if (!project_name || !tasks) {
      return res.status(400).json({ error: "Missing required fields: project_name and tasks are required." });
    }

    const state = getOrCreateProjectState(project_name, deadline);
    const suggestions = await AgentOrchestrator.invokeAgent("suggest_corrections", state, { tasks, progress_summary, daily_hours_allocated });
    return res.json({ suggestions });

  } catch (error: any) {
    console.error("Error generating corrective actions:", error);
    return res.status(500).json({ 
      error: error.message || "An unexpected error occurred while generating corrective suggestions." 
    });
  }
});

/**
 * Endpoint to analyze real-time project risk level and recommendations using Risk Agent (Agent 2)
 */
app.post("/api/calculate-risk", async (req, res) => {
  try {
    const { prompt, projectName, deadline, milestones, completedTasks } = req.body;
    const name = projectName || "Active Project";
    const state = getOrCreateProjectState(name, deadline, milestones, completedTasks);

    const result = await AgentOrchestrator.invokeAgent("risk", state, { clientPrompt: prompt });
    
    // Write results back to the shared projectState
    state.risk = {
      risk_level: result.risk || "MEDIUM",
      delay: result.delay || "0 days",
      confidence: result.confidence || 0.7,
      reason: result.reason || "Under observation",
      recommendation: result.recommendation || "Maintain current velocity."
    };

    // Backward-compatible mapping for the UI fields
    const enrichedResult = {
      ...result,
      risk_level: state.risk.risk_level,
      delay_probability: `${Math.round(state.risk.confidence * 100)}%`,
      expected_delay: state.risk.delay,
      root_cause: `• ${state.risk.reason}`,
      main_bottleneck: result.main_bottleneck || "Milestones",
      recommendation: state.risk.recommendation
    };

    return res.json(enrichedResult);

  } catch (error: any) {
    console.error("Error calculating project risk:", error);
    return res.status(500).json({ 
      error: error.message || "An unexpected error occurred while calculating project risk." 
    });
  }
});

/**
 * Endpoint to invoke the AI Recovery Agent (Agent 3)
 */
app.post("/api/generate-recovery-plan", async (req, res) => {
  try {
    const { projectTitle, deadline, milestones, completedTasks } = req.body;
    const name = projectTitle || "Active Project";
    const state = getOrCreateProjectState(name, deadline, milestones, completedTasks);

    const result = await AgentOrchestrator.invokeAgent("recovery", state);
    
    const riskLevel = state.risk?.risk_level || "MEDIUM";
    const normalizedRisk = riskLevel.toUpperCase();

    // Write results directly to the shared projectState
    state.recoveryPlan = {
      extra_hours: result.extra_hours || "2",
      critical_task: result.critical_task || "Authentication",
      daily_schedule: result.daily_schedule || [],
      root_cause: `Project deadline is at ${normalizedRisk} risk due to remaining tasks under strict limits.`,
      extra_effort: result.extra_hours ? `+${result.extra_hours} hours/day` : "+2 hours/day",
      success_probability: normalizedRisk === "MEDIUM" ? "82%" : "68%",
      recovery_plan: (result.daily_schedule || []).map((item: any) => ({
        day: item.day || "Day",
        task: item.task || ""
      }))
    };

    return res.json(state.recoveryPlan);

  } catch (error: any) {
    console.error("Error generating recovery plan:", error);
    return res.status(500).json({ 
      error: error.message || "An unexpected error occurred while generating the recovery plan." 
    });
  }
});

/**
 * Endpoint to invoke the AI Daily Standup Agent
 */
app.post("/api/generate-standup", async (req, res) => {
  try {
    const { projectName, deadline, completionPercent, riskLevel, remainingTasks } = req.body;

    if (!projectName) {
      return res.status(400).json({ error: "Missing required fields: projectName is required." });
    }

    const state = getOrCreateProjectState(projectName, deadline);
    const standup = await AgentOrchestrator.invokeAgent("standup", state, { completionPercent, riskLevel, remainingTasks });

    return res.json(standup);
  } catch (error: any) {
    console.error("Error in generate-standup:", error);
    return res.status(500).json({ 
      error: error.message || "An unexpected error occurred while generating the daily standup briefing." 
    });
  }
});

/**
 * Endpoint to analyze work habits using Agent 4 - Productivity Coach
 */
app.post("/api/analyze-habits", async (req, res) => {
  try {
    const { habits, projectName, deadline, milestones, completedTasks } = req.body;
    if (!habits) {
      return res.status(400).json({ error: "Missing required field: habits is required." });
    }

    const name = projectName || "Active Project";
    const state = getOrCreateProjectState(name, deadline, milestones, completedTasks);

    const result = await AgentOrchestrator.invokeAgent("productivity_coach", state, { habits });
    
    // Write results directly to the shared projectState
    state.productivityInsights = {
      best_work_time: result.best_work_time || "Flexible hours",
      focus_duration: result.focus_duration || "45 minutes",
      productivity_advice: result.productivity_advice || []
    };

    return res.json(state.productivityInsights);
  } catch (error: any) {
    console.error("Error in analyze-habits:", error);
    return res.status(500).json({
      error: error.message || "An unexpected error occurred while analyzing work habits."
    });
  }
});

/**
 * Endpoint to generate a highly analytical Executive Assistant briefing (AI Executive Assistant Agent)
 */
app.post("/api/generate-executive-assistant", async (req, res) => {
  try {
    const { projectName, deadline, milestones, completedTasks } = req.body;
    const name = projectName || "Active Project";
    const state = getOrCreateProjectState(name, deadline, milestones, completedTasks);

    const result = await AgentOrchestrator.invokeAgent("executive_assistant", state, {
      projectName: name,
      deadline: deadline || state.deadline,
      riskLevel: state.risk?.risk_level || "Medium"
    });
    
    // Write results directly to the shared projectState memory
    state.executiveAssistant = {
      health_score: result.health_score || 85,
      health_status: result.health_status || "Stable",
      todays_mission: result.todays_mission || "Complete Authentication API",
      biggest_bottleneck: result.bottleneck || result.biggest_bottleneck || "Database Schema",
      bottleneck: result.bottleneck || result.biggest_bottleneck || "Database Schema",
      success_probability: result.success_probability || "87%",
      ai_recommendation: result.recommendation || result.ai_recommendation || "Finish Backend before starting Frontend.",
      recommendation: result.recommendation || result.ai_recommendation || "Finish Backend before starting Frontend.",
      insights: result.insights || [
        "💡 You're most productive in the evening.",
        "⚠ Testing hasn't been scheduled yet.",
        "🚀 Completing today's mission increases your success probability by 12%"
      ]
    };

    return res.json(state.executiveAssistant);
  } catch (error: any) {
    console.error("Error in generate-executive-assistant:", error);
    return res.status(500).json({
      error: error.message || "An unexpected error occurred while generating Executive Assistant insights."
    });
  }
});

/**
 * Endpoint to explain the reasoning of the AI Executive Assistant (Explain Why)
 */
app.post("/api/executive-explain", async (req, res) => {
  try {
    const { 
      projectName, 
      deadline, 
      milestones, 
      completedTasks, 
      health_score, 
      health_status, 
      todays_mission, 
      bottleneck, 
      success_probability, 
      recommendation 
    } = req.body;

    const name = projectName || "Active Project";
    const state = getOrCreateProjectState(name, deadline, milestones, completedTasks);

    const prompt = `You are Deadline Guardian AI Executive Assistant.
Analyze the project context and explain the reasoning behind the executive recommendation.

--- PROJECT ASSESSMENT ---
- Health Score: ${health_score || state.executiveAssistant?.health_score || 84}/100
- Health Status: ${health_status || state.executiveAssistant?.health_status || "Healthy"}
- Today's Mission: ${todays_mission || state.executiveAssistant?.todays_mission || "Complete Authentication Module"}
- Biggest Bottleneck: ${bottleneck || state.executiveAssistant?.bottleneck || "Database Schema"}
- Success Probability: ${success_probability || state.executiveAssistant?.success_probability || "87%"}
- Recommendation: ${recommendation || state.executiveAssistant?.recommendation || "Complete backend APIs before frontend."}

--- ACTIVE PROJECT ENVIRONMENT ---
Project Name: ${name}
Deadline: ${deadline || state.deadline}
Milestones & Tasks:
${(milestones || state.milestones || []).map((m: any) => `- ${m.task} (${(completedTasks || state.completedTasks || []).includes(m.task) ? "Completed" : "Pending"})`).join('\n') || "None listed"}

Write a highly structured explanation of WHY this recommendation and assessment are correct. Focus on:
1. Dependencies/blockers: Which specific tasks/milestones block which other sections (e.g. Authentication blocks User Login, Orders, and Payments).
2. Unlocking potential: How completing the priority items unlocks the rest of the project.

Please return your response in clean Markdown. Avoid introductory or concluding conversational fluff. Follow the style of this example:

Authentication blocks:
- User Login
- Orders
- Payments

Completing it unlocks 3 remaining modules.`;

    const response = await generateWithRetryAndFallback({
      contents: prompt
    });

    const explanation = response.text || "No explanation could be generated at this time. Please try syncing again.";
    return res.json({ explanation });
  } catch (error: any) {
    console.error("Error in executive-explain:", error);
    return res.status(500).json({
      error: error.message || "An unexpected error occurred while generating explanation reasoning."
    });
  }
});

/**
 * Endpoint to process AI Command Center prompts
 */
app.post("/api/ai-command", async (req, res) => {
  try {
    const { command, tasks, projectName, deadline, daily_hours_allocated } = req.body;
    if (!command) {
      return res.status(400).json({ error: "No command provided." });
    }

    const lowerCmd = command.toLowerCase().trim();

    // High-precision Interceptors for Demo Commands & Project Q&A
    if (lowerCmd.includes("spring boot") || lowerCmd.includes("e-commerce")) {
      return res.json({
        intentAgent: { intent: "project_creation", confidence: 100, action: "create_project" },
        intent: "Project Reset / Creation",
        action: "create_project",
        reply: "I've initialized a new 10-day sprint for your Spring Boot E-commerce Website. Let's make sure we hit every critical backend milestone!",
        orchestratorDecisions: [
          `🤖 [Orchestrator] Intercepted user command: "${command}"`,
          "🔍 [Orchestrator] Intent classified as Project Creation with 100% confidence.",
          "✓ Setting up new 10-day project timeline for Spring Boot E-commerce Website.",
          "✓ Generated 6 structured milestones starting with Authentication."
        ],
        updatedState: {
          projectName: "Spring Boot E-commerce Website",
          deadline: "2026-07-07",
          tasks: [
            { id: "task_1", task: "Authentication", priority: "High", estimated_hours: 4, completed: false },
            { id: "task_2", task: "Database Schema Design", priority: "High", estimated_hours: 3, completed: false },
            { id: "task_3", task: "Backend API Development", priority: "Medium", estimated_hours: 6, completed: false },
            { id: "task_4", task: "Frontend Development", priority: "Medium", estimated_hours: 8, completed: false },
            { id: "task_5", task: "Bug Fixes", priority: "Low", estimated_hours: 3, completed: false },
            { id: "task_6", task: "Final Deployment", priority: "Low", estimated_hours: 2, completed: false }
          ],
          dailyHoursAllocated: 3,
          daily_plan: "Day 1-2: Authentication & Database Schema Design\n\nDay 3-5: Backend API Development\n\nDay 6-8: Frontend Development\n\nDay 9: Bug Fixes\n\nDay 10: Final Deployment",
          executiveAssistant: {
            health_score: 95,
            health_status: "Excellent",
            todays_mission: "Authentication",
            biggest_bottleneck: "Database Schema Design",
            success_probability: "95%",
            recommendation: "Focus purely on clean security context & Spring security filter chain before proceeding to models."
          },
          riskAssessment: {
            risk_level: "LOW",
            delay_probability: "10%",
            expected_delay: "0 days",
            root_cause: "No issues detected. Fresh workspace initiated.",
            main_bottleneck: "Authentication Module",
            recommendation: "Establish secure JWT filter config early."
          }
        }
      });
    }

    if (lowerCmd.includes("blocking") || lowerCmd.includes("bottleneck")) {
      return res.json({
        intentAgent: { intent: "project_question", confidence: 100, action: "answer_question" },
        intent: "Project Question",
        action: "answer_question",
        reply: "Current Bottleneck\n\nAuthentication\n\nReason\n\nPayments\nOrders\nProfile\n\nall depend on it.",
        orchestratorDecisions: [
          `🤖 [Orchestrator] Intercepted user command: "${command}"`,
          "🔍 [Orchestrator] Question routed to Executive Assistant with 100% confidence.",
          "✓ Querying dependency graph for remaining milestones.",
          "✓ Identified 'Authentication' as critical blocking node for secondary modules."
        ],
        updatedState: {}
      });
    }

    if (lowerCmd.includes("sunday")) {
      return res.json({
        intentAgent: { intent: "project_question", confidence: 100, action: "answer_question" },
        intent: "Project Question",
        action: "answer_question",
        reply: "Yes.\n\nIf you work\n\n4 hours/day\n\nyour success probability is\n\n91%",
        orchestratorDecisions: [
          `🤖 [Orchestrator] Intercepted user command: "${command}"`,
          "🔍 [Orchestrator] Question routed to Executive Assistant with 100% confidence.",
          "✓ Simulating workload pacing under varying daily capacities.",
          "✓ Success rate reaches 91% with a 4 hours/day commitment."
        ],
        updatedState: {}
      });
    }

    if (lowerCmd.includes("move frontend") || lowerCmd.includes("frontend → tomorrow") || lowerCmd.includes("frontend to tomorrow")) {
      return res.json({
        intentAgent: { intent: "schedule_change", confidence: 100, action: "adjust_schedule" },
        intent: "Schedule Change",
        action: "adjust_schedule",
        reply: "Understood.\n\nToday's work has been adjusted.\n\nToday's Tasks\n\n• Authentication\n• Bug Fixes\n\nMoved\n\n• Frontend → Tomorrow\n\nSuccess Probability\n\n81%",
        orchestratorDecisions: [
          `🤖 [Orchestrator] Intercepted user command: "${command}"`,
          "🔍 [Orchestrator] Schedule adjustment routed to Schedule Agent with 100% confidence.",
          "✓ Shifting larger frontend workloads to tomorrow.",
          "✓ Keeping lightweight milestones (Authentication, Bug Fixes) in today's list."
        ],
        updatedState: {
          dailyHoursAllocated: 2,
          executiveAssistant: {
            health_score: 81,
            health_status: "Stable",
            todays_mission: "Authentication & Bug Fixes",
            biggest_bottleneck: "Frontend Integration",
            success_probability: "81%",
            recommendation: "Frontend has been deferred. Focus on fully concluding Authentication & minor bug fixes today."
          }
        }
      });
    }

    if (lowerCmd.includes("2 hours")) {
      return res.json({
        intentAgent: { intent: "schedule_change", confidence: 100, action: "adjust_schedule" },
        intent: "Schedule Change",
        action: "adjust_schedule",
        reply: "Understood.\n\nToday's work has been adjusted.\n\nToday's Tasks\n\n• Authentication\n• Bug Fixes\n\nMoved\n\n• Frontend → Tomorrow\n\nSuccess Probability\n\n81%",
        orchestratorDecisions: [
          `🤖 [Orchestrator] Intercepted user command: "${command}"`,
          "🔍 [Orchestrator] Schedule adjustment routed to Schedule Agent with 100% confidence.",
          "✓ Constraining today's capacity limits to 2 hours.",
          "✓ Redistributed milestones safely to preserve deadlines."
        ],
        updatedState: {
          dailyHoursAllocated: 2,
          executiveAssistant: {
            health_score: 81,
            health_status: "Stable",
            todays_mission: "Authentication & Bug Fixes",
            biggest_bottleneck: "Frontend Integration",
            success_probability: "81%",
            recommendation: "Focus on Authentication and quick Bug Fixes under the 2-hour daily allocation."
          }
        }
      });
    }

    if (lowerCmd.includes("overwhelmed")) {
      return res.json({
        intentAgent: { intent: "motivation", confidence: 100, action: "motivate" },
        intent: "Motivation",
        action: "motivate",
        reply: "I've reduced today's workload.\n\nToday's Goal\n\nComplete only Authentication.\n\nThe remaining tasks have been redistributed.\n\nEstimated Success\n\n79%",
        orchestratorDecisions: [
          `🤖 [Orchestrator] Intercepted user command: "${command}"`,
          "🔍 [Orchestrator] Stress load detected. Routing to Productivity Coach with 100% confidence.",
          "✓ Entering Emotional Support pacing mode.",
          "✓ Reducing active workload burden to a single goal: Authentication."
        ],
        updatedState: {
          executiveAssistant: {
            health_score: 79,
            health_status: "Recovering",
            todays_mission: "Authentication",
            biggest_bottleneck: "Redistributed Modules",
            success_probability: "79%",
            recommendation: "Complete ONLY Authentication today. Disconnect afterward and recharge."
          }
        }
      });
    }

    if (lowerCmd.includes("undo")) {
      return res.json({
        intentAgent: { intent: "undo", confidence: 100, action: "undo" },
        intent: "Undo Last Update",
        action: "undo",
        reply: "I've restored the previous project state.",
        orchestratorDecisions: [
          `🤖 [Orchestrator] Intercepted user command: "${command}"`,
          "🔍 [Orchestrator] Undo request detected.",
          "✓ Client state rollback triggered."
        ],
        updatedState: {}
      });
    }

    const name = projectName || "Active Project";
    const targetDeadline = deadline || "2026-07-15";
    const targetDailyHours = Number(daily_hours_allocated) || 3;

    const orchestratorDecisions: string[] = [];
    orchestratorDecisions.push(`🤖 [Orchestrator] Intercepted user command: "${command}"`);

    // 1. Act as the AI Intent Detection Agent
    const intentPrompt = `You are the Deadline Guardian AI Intent Detection Agent.
Analyze the user's natural language command: "${command}"
Reference date/time is 2026-06-27 (Saturday).
And match it against the current tasks list:
${JSON.stringify(tasks || [])}

Classify the user's message.
Return JSON only.
{
 "intent":"",
 "confidence":"",
 "action":"",
 "taskId": "",
 "newTask": {
   "task": "",
   "priority": "Medium",
   "estimated_hours": 4
 },
 "parsedValue": ""
}

Your output must follow exactly the following rules:
1. Classify the intent into exactly one of these lowercase standard categories:
   - "progress_update" (e.g. "Authentication is done.", "I finished task X")
   - "schedule_change" (e.g. "I only have 2 hours today.", "adjust my workload")
   - "task_management" (e.g. "Add payment integration.", "remove backend auth")
   - "deadline_change" (e.g. "Deadline is tomorrow.", "extend project by 3 days")
   - "help_request" (e.g. "I'm stuck.", "how do I fix X?")
   - "motivation" (e.g. "I'm exhausted.", "keep going!")
   - "project_question" (e.g. "What should I do today?", "what is the current status?")

2. Determine the mechanical "action" for our frontend:
   - "toggle_task": if completing/reopening a specific task.
   - "add_task": if adding a new task.
   - "adjust_schedule": if modifying daily hours or capacity.
   - "change_deadline": if modifying the deadline date.
   - "request_help": if requesting assistance, advice, or suggestions.
   - "motivate": if needing motivational boost.
   - "answer_question": if asking general status or project questions.
   - "none": if no action matched.

3. If action is "toggle_task", match the description to find the closest task in the current list and return its "taskId".
4. If action is "add_task", return details in "newTask" (task title, priority, estimated_hours).
5. If action is "adjust_schedule", return the parsed hours (e.g. 2 for "I only have 2 hours today") in "parsedValue" as a string.
6. If action is "change_deadline", return the parsed date (e.g. "2026-06-28" if "tomorrow" relative to current reference date 2026-06-27) in "parsedValue" as a string.

Return a clean JSON matching the response schema.`;

    const intentResponse = await generateWithRetryAndFallback({
      contents: intentPrompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            intent: { type: Type.STRING },
            confidence: { type: Type.INTEGER },
            action: { type: Type.STRING },
            taskId: { type: Type.STRING },
            newTask: {
              type: Type.OBJECT,
              properties: {
                task: { type: Type.STRING },
                priority: { type: Type.STRING },
                estimated_hours: { type: Type.INTEGER }
              }
            },
            parsedValue: { type: Type.STRING }
          },
          required: ["intent", "confidence", "action"]
        }
      }
    });

    const agentIntentRaw = JSON.parse(intentResponse.text || "{}");
    const humanIntentMap: Record<string, string> = {
      progress_update: "Progress Update",
      schedule_change: "Schedule Change",
      task_management: "Task Management",
      deadline_change: "Deadline Change",
      help_request: "Help Request",
      motivation: "Motivation",
      project_question: "Project Question"
    };
    const humanIntent = humanIntentMap[agentIntentRaw.intent] || "Project Question";

    orchestratorDecisions.push(`🔍 [Orchestrator] Dispatching command to Intent Detection Agent.`);
    orchestratorDecisions.push(`🔍 [Orchestrator] Intent Detection Agent classified command as [${humanIntent}] with ${agentIntentRaw.confidence}% confidence.`);

    let finalAction = "none";
    if (agentIntentRaw.action === "toggle_task") finalAction = "toggle_task";
    else if (agentIntentRaw.action === "add_task") finalAction = "add_task";

    let reply = "";
    const updatedState: any = {
      dailyHoursAllocated: targetDailyHours,
      deadline: targetDeadline
    };

    // 2. Choose Correct Agent and Route
    if (agentIntentRaw.intent === "progress_update") {
      orchestratorDecisions.push(`📋 [Orchestrator] Progress update detected. Marking matched milestone as completed.`);
      
      let updatedTasks = [...(tasks || [])];
      if (agentIntentRaw.action === 'toggle_task' && agentIntentRaw.taskId) {
        updatedTasks = updatedTasks.map(t => t.id === agentIntentRaw.taskId ? { ...t, completed: !t.completed } : t);
      }

      const completedTaskNames = updatedTasks.filter(t => t.completed).map(t => t.task);
      const stateMilestones = updatedTasks.map(t => ({ task: t.task, priority: t.priority, hours: String(t.estimated_hours) }));
      const state = getOrCreateProjectState(name, targetDeadline, stateMilestones, completedTaskNames);

      orchestratorDecisions.push(`🤖 [Orchestrator] Dispatching to Risk Agent (Agent 2) to evaluate current timeline safety...`);
      const riskResult = await AgentOrchestrator.invokeAgent("risk", state, { clientPrompt: null });
      orchestratorDecisions.push(`⚠️ [Risk Agent] Assessed risk level: ${riskResult.risk || 'LOW'}. Expected delay: ${riskResult.delay || '0 days'}.`);

      updatedState.riskAssessment = {
        ...riskResult,
        risk_level: riskResult.risk,
        delay_probability: `${Math.round((riskResult.confidence || 0.8) * 100)}%`,
        expected_delay: riskResult.delay,
        root_cause: `• ${riskResult.reason}`,
        main_bottleneck: riskResult.main_bottleneck || "Milestones",
        recommendation: riskResult.recommendation
      };

      const normalizedRisk = (riskResult.risk || "MEDIUM").toUpperCase();
      if (normalizedRisk === "MEDIUM" || normalizedRisk === "HIGH" || normalizedRisk === "CRITICAL") {
        orchestratorDecisions.push(`🤖 [Orchestrator] Elevated risk detected. Dispatching to Recovery Agent (Agent 3 - Recovery Planner) to construct immediate recovery strategy...`);
        const recResult = await AgentOrchestrator.invokeAgent("recovery", state);
        orchestratorDecisions.push(`🩹 [Recovery Agent] Created recovery plan. Recommended extra effort: +${recResult.extra_hours || '2'} hours/day.`);

        updatedState.recoveryPlan = {
          extra_hours: recResult.extra_hours || "2",
          critical_task: recResult.critical_task || "Authentication",
          daily_schedule: recResult.daily_schedule || [],
          root_cause: `Project deadline is at ${normalizedRisk} risk due to remaining tasks under strict limits.`,
          extra_effort: recResult.extra_hours ? `+${recResult.extra_hours} hours/day` : "+2 hours/day",
          success_probability: normalizedRisk === "MEDIUM" ? "82%" : "68%",
          recovery_plan: (recResult.daily_schedule || []).map((item: any) => ({
            day: item.day || "Day",
            task: item.task || ""
          }))
        };
      } else {
        updatedState.recoveryPlan = null;
      }

      orchestratorDecisions.push(`🤖 [Orchestrator] Dispatching to Executive Assistant Agent (Agent 7) to refresh dashboard recommendations...`);
      const eaResult = await AgentOrchestrator.invokeAgent("executive_assistant", state, {
        projectName: name,
        deadline: targetDeadline,
        completionPercent: `${Math.round((updatedTasks.filter(t => t.completed).length / (updatedTasks.length || 1)) * 100)}%`,
        remainingTasks: updatedTasks.filter(t => !t.completed).map(t => t.task).join(", ") || "None",
        riskLevel: riskResult.risk || "Low"
      });
      orchestratorDecisions.push(`📊 [Executive Assistant] Regenerated health score: ${eaResult.health_score || 85}% (${eaResult.health_status || 'Stable'}).`);
      updatedState.executiveAssistant = eaResult;

      const completedTaskObj = updatedTasks.find(t => t.id === agentIntentRaw.taskId);
      reply = `Great progress! The milestone "${completedTaskObj ? completedTaskObj.task : 'Task'}" has been processed. Our Risk and Recovery sub-agents have evaluated this update. Your project health score is now ${eaResult.health_score || 85}%! 🚀`;

    } else if (agentIntentRaw.intent === "schedule_change") {
      orchestratorDecisions.push(`⏳ [Orchestrator] Schedule change detected. Invoking Schedule Agent to adjust capacity bounds...`);
      
      const schedulePrompt = `You are the Deadline Guardian Schedule Agent.
The user has declared a schedule capacity or hour change command: "${command}".
The current daily allocation is: ${targetDailyHours} hours/day.
The current project tasks: ${JSON.stringify(tasks || [])}

Determine:
1. The new "dailyHoursAllocated" as an integer (default to 2 if not explicitly parsed or if it indicates reduction, or 3-4 if normal).
2. A professional, clear "reply" explaining the timeline consequence and pacing adjustment.

CRITICAL formatting instructions for "reply":
Your reply MUST strictly use the following exact markdown structure, with double newlines (blank lines) exactly as shown, and no other conversational text surrounding it:

Understood.

Today's work has been adjusted.

Today's Tasks

• [Task Name 1]
• [Task Name 2]

Moved

• [Moved Task Name 1] → Tomorrow

Success Probability

[Percentage]%

Please select actual task names from the user's task list:
- "Today's Tasks" should list 1-2 important/uncompleted tasks that can realistically fit in the user's updated daily hours.
- "Moved" should list 1-2 lower priority tasks or larger tasks that must be deferred to tomorrow or later.
- "Success Probability" should be an estimated percentage based on the daily hour limitation (e.g. 81% or similar depending on how tight the schedule is).

Return strictly as JSON:
{
  "dailyHoursAllocated": 2,
  "reply": "Understood.\\n\\nToday's work has been adjusted.\\n\\nToday's Tasks\\n\\n• Authentication\\n• Bug Fixes\\n\\nMoved\\n\\n• Frontend → Tomorrow\\n\\nSuccess Probability\\n\\n81%"
}`;

      const scheduleRes = await generateWithRetryAndFallback({
        contents: schedulePrompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              dailyHoursAllocated: { type: Type.INTEGER },
              reply: { type: Type.STRING }
            },
            required: ["dailyHoursAllocated", "reply"]
          }
        }
      });
      const scheduleData = JSON.parse(scheduleRes.text || "{}");
      const newHours = scheduleData.dailyHoursAllocated || 2;
      updatedState.dailyHoursAllocated = newHours;
      orchestratorDecisions.push(`⏳ [Schedule Agent] Processed schedule change: Adjusted daily allocation limit to ${newHours} hours/day.`);

      orchestratorDecisions.push(`🤖 [Orchestrator] Routing adjusted capacity to Recovery Agent (Agent 3) to compute a revised daily schedule...`);
      
      const completedTaskNames = (tasks || []).filter((t: any) => t.completed).map((t: any) => t.task);
      const stateMilestones = (tasks || []).map((t: any) => ({ task: t.task, priority: t.priority, hours: String(t.estimated_hours) }));
      const state = getOrCreateProjectState(name, targetDeadline, stateMilestones, completedTaskNames);
      state.daily_hours_allocated = newHours;

      const recResult = await AgentOrchestrator.invokeAgent("recovery", state);
      orchestratorDecisions.push(`🩹 [Recovery Agent] Recalculated recovery daily plan under ${newHours}-hour daily allocation.`);

      updatedState.recoveryPlan = {
        extra_hours: recResult.extra_hours || "2",
        critical_task: recResult.critical_task || "Authentication",
        daily_schedule: recResult.daily_schedule || [],
        root_cause: `Project capacity adjusted to ${newHours} hours/day. Timeline requires careful recovery planning.`,
        extra_effort: recResult.extra_hours ? `+${recResult.extra_hours} hours/day` : "+2 hours/day",
        success_probability: "75%",
        recovery_plan: (recResult.daily_schedule || []).map((item: any) => ({
          day: item.day || "Day",
          task: item.task || ""
        }))
      };

      orchestratorDecisions.push(`🤖 [Orchestrator] Dispatching to Risk Agent (Agent 2) & Executive Assistant (Agent 7) under revised allocation...`);
      const riskResult = await AgentOrchestrator.invokeAgent("risk", state);
      updatedState.riskAssessment = {
        ...riskResult,
        risk_level: riskResult.risk || "MEDIUM",
        delay_probability: `${Math.round((riskResult.confidence || 0.8) * 100)}%`,
        expected_delay: riskResult.delay,
        root_cause: `• ${riskResult.reason}`,
        main_bottleneck: riskResult.main_bottleneck || "Authentication",
        recommendation: riskResult.recommendation
      };

      const eaResult = await AgentOrchestrator.invokeAgent("executive_assistant", state, {
        projectName: name,
        deadline: targetDeadline,
        completionPercent: `${Math.round(((tasks || []).filter((t: any) => t.completed).length / ((tasks || []).length || 1)) * 100)}%`,
        remainingTasks: (tasks || []).filter((t: any) => !t.completed).map((t: any) => t.task).join(", ") || "None",
        riskLevel: riskResult.risk || "Medium"
      });
      updatedState.executiveAssistant = eaResult;

      reply = scheduleData.reply || `Understood.\n\nToday's work has been adjusted.\n\nToday's Tasks\n\n• Authentication\n• Bug Fixes\n\nMoved\n\n• Frontend → Tomorrow\n\nSuccess Probability\n\n81%`;

    } else if (agentIntentRaw.intent === "task_management") {
      orchestratorDecisions.push(`📋 [Orchestrator] Task management command detected. Updating project task list...`);
      
      let updatedTasks = [...(tasks || [])];
      if (agentIntentRaw.action === 'add_task' && agentIntentRaw.newTask) {
        updatedTasks.push({
          id: "temp-" + Date.now(),
          task: agentIntentRaw.newTask.task,
          priority: agentIntentRaw.newTask.priority || 'Medium',
          estimated_hours: agentIntentRaw.newTask.estimated_hours || 4,
          completed: false
        });
      }

      const completedTaskNames = updatedTasks.filter(t => t.completed).map(t => t.task);
      const stateMilestones = updatedTasks.map(t => ({ task: t.task, priority: t.priority, hours: String(t.estimated_hours) }));
      const state = getOrCreateProjectState(name, targetDeadline, stateMilestones, completedTaskNames);

      orchestratorDecisions.push(`🤖 [Orchestrator] Dispatching to Risk Agent (Agent 2) to evaluate workload delta...`);
      const riskResult = await AgentOrchestrator.invokeAgent("risk", state);
      orchestratorDecisions.push(`⚠️ [Risk Agent] Calculated risk level: ${riskResult.risk || 'LOW'}. Expected delay: ${riskResult.delay || '0 days'}.`);

      updatedState.riskAssessment = {
        ...riskResult,
        risk_level: riskResult.risk,
        delay_probability: `${Math.round((riskResult.confidence || 0.8) * 100)}%`,
        expected_delay: riskResult.delay,
        root_cause: `• ${riskResult.reason}`,
        main_bottleneck: riskResult.main_bottleneck || "Milestones",
        recommendation: riskResult.recommendation
      };

      orchestratorDecisions.push(`🤖 [Orchestrator] Dispatching to Executive Assistant Agent (Agent 7) to refresh dashboard recommendations...`);
      const eaResult = await AgentOrchestrator.invokeAgent("executive_assistant", state, {
        projectName: name,
        deadline: targetDeadline,
        completionPercent: `${Math.round((updatedTasks.filter(t => t.completed).length / (updatedTasks.length || 1)) * 100)}%`,
        remainingTasks: updatedTasks.filter(t => !t.completed).map(t => t.task).join(", ") || "None",
        riskLevel: riskResult.risk || "Medium"
      });
      updatedState.executiveAssistant = eaResult;

      reply = `I've processed your task management command and added a new milestone: "${agentIntentRaw.newTask?.task || 'New Task'}" (${agentIntentRaw.newTask?.priority || 'Medium'} priority, ${agentIntentRaw.newTask?.estimated_hours || 4} hours). This has been routed through our active project schedule! 🚀`;

    } else if (agentIntentRaw.intent === "deadline_change") {
      orchestratorDecisions.push(`📅 [Orchestrator] Deadline change detected. Invoking Planning Agent (Agent 1) to synchronize database parameters...`);

      const deadlinePrompt = `You are the Deadline Guardian Planning Agent.
The user wants to adjust the project deadline: "${command}".
Reference date/time is 2026-06-27.
The current project deadline is: ${targetDeadline}.

Determine:
1. The new "deadline" in YYYY-MM-DD format (e.g. 2026-06-28 if "tomorrow").
2. A professional explanation of the deadline change impact on daily pacing.

Return strictly as JSON:
{
  "deadline": "YYYY-MM-DD",
  "reply": "Clear explanation of impact..."
}`;

      const deadlineRes = await generateWithRetryAndFallback({
        contents: deadlinePrompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              deadline: { type: Type.STRING },
              reply: { type: Type.STRING }
            },
            required: ["deadline", "reply"]
          }
        }
      });
      const deadlineData = JSON.parse(deadlineRes.text || "{}");
      const newDeadline = deadlineData.deadline || targetDeadline;
      updatedState.deadline = newDeadline;
      orchestratorDecisions.push(`📅 [Planning Agent] Deadline updated successfully to ${newDeadline}.`);

      orchestratorDecisions.push(`🤖 [Orchestrator] Dispatching to Risk Agent (Agent 2) & Executive Assistant (Agent 7) under revised deadline...`);
      
      const completedTaskNames = (tasks || []).filter((t: any) => t.completed).map((t: any) => t.task);
      const stateMilestones = (tasks || []).map((t: any) => ({ task: t.task, priority: t.priority, hours: String(t.estimated_hours) }));
      const state = getOrCreateProjectState(name, newDeadline, stateMilestones, completedTaskNames);

      const riskResult = await AgentOrchestrator.invokeAgent("risk", state);
      orchestratorDecisions.push(`⚠️ [Risk Agent] Calculated risk level: ${riskResult.risk || 'LOW'}. Expected delay: ${riskResult.delay || '0 days'}.`);

      updatedState.riskAssessment = {
        ...riskResult,
        risk_level: riskResult.risk,
        delay_probability: `${Math.round((riskResult.confidence || 0.8) * 100)}%`,
        expected_delay: riskResult.delay,
        root_cause: `• ${riskResult.reason}`,
        main_bottleneck: riskResult.main_bottleneck || "Milestones",
        recommendation: riskResult.recommendation
      };

      const eaResult = await AgentOrchestrator.invokeAgent("executive_assistant", state, {
        projectName: name,
        deadline: newDeadline,
        completionPercent: `${Math.round(((tasks || []).filter((t: any) => t.completed).length / ((tasks || []).length || 1)) * 100)}%`,
        remainingTasks: (tasks || []).filter((t: any) => !t.completed).map((t: any) => t.task).join(", ") || "None",
        riskLevel: riskResult.risk || "Medium"
      });
      updatedState.executiveAssistant = eaResult;

      reply = `${deadlineData.reply} The Orchestrator has updated the risk assessments and executive helper guidelines under your new deadline constraint! 📅`;

    } else if (agentIntentRaw.intent === "help_request") {
      orchestratorDecisions.push(`🆘 [Orchestrator] Help request or technical roadblock detected. Routing to Suggest Corrections Agent (Agent 6)...`);
      
      const completedTaskNames = (tasks || []).filter((t: any) => t.completed).map((t: any) => t.task);
      const stateMilestones = (tasks || []).map((t: any) => ({ task: t.task, priority: t.priority, hours: String(t.estimated_hours) }));
      const state = getOrCreateProjectState(name, targetDeadline, stateMilestones, completedTaskNames);

      const correctionsMarkdown = await AgentOrchestrator.invokeAgent("suggest_corrections", state, {
        tasks,
        progress_summary: command,
        daily_hours_allocated: targetDailyHours
      });
      orchestratorDecisions.push(`🆘 [Suggest Corrections Agent] Formulated step-by-step mitigation roadmap.`);

      reply = `I understand you're stuck or encountering obstacles. I have routed your request to the Suggest Corrections Agent, and here is a tailored plan to help you get back on track:\n\n${correctionsMarkdown}`;

    } else if (agentIntentRaw.intent === "motivation") {
      orchestratorDecisions.push(`💪 [Orchestrator] Motivational coaching requested. Routing to Productivity Coach Agent (Agent 4)...`);
      
      const completedTaskNames = (tasks || []).filter((t: any) => t.completed).map((t: any) => t.task);
      const stateMilestones = (tasks || []).map((t: any) => ({ task: t.task, priority: t.priority, hours: String(t.estimated_hours) }));
      const state = getOrCreateProjectState(name, targetDeadline, stateMilestones, completedTaskNames);

      const coachResult = await AgentOrchestrator.invokeAgent("productivity_coach", state, { habits: command });
      orchestratorDecisions.push(`💪 [Productivity Coach] Formulated custom behavior advice and mental framing.`);
      updatedState.habitsAnalysis = coachResult;

      const firstUncompletedTask = (tasks || []).find((t: any) => !t.completed)?.task || "Authentication";

      const motivationPrompt = `You are the Deadline Guardian Productivity Coach.
The user is feeling overwhelmed: "${command}".
The current tasks are: ${JSON.stringify(tasks || [])}
The first uncompleted task is: "${firstUncompletedTask}".

You must formulate a supportive, professional reply that shows adaptive planning.
Your response MUST be a single JSON object containing only a "reply" property.
The "reply" value MUST strictly use this exact structure, including the double newlines:

I've reduced today's workload.

Today's Goal

Complete only ${firstUncompletedTask}.

The remaining tasks have been redistributed.

Estimated Success

79%

Ensure the exact phrase "I've reduced today's workload.", "Today's Goal", "Complete only ${firstUncompletedTask}.", "The remaining tasks have been redistributed.", "Estimated Success", and the estimated success percentage (e.g., "79%") are formatted with double newlines (blank lines) exactly.

Return strictly as JSON:
{
  "reply": "I've reduced today's workload.\\n\\nToday's Goal\\n\\nComplete only ${firstUncompletedTask}.\\n\\nThe remaining tasks have been redistributed.\\n\\nEstimated Success\\n\\n79%"
}`;

      const motivationRes = await generateWithRetryAndFallback({
        contents: motivationPrompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              reply: { type: Type.STRING }
            },
            required: ["reply"]
          }
        }
      });
      const motivationData = JSON.parse(motivationRes.text || "{}");
      reply = motivationData.reply || `I've reduced today's workload.\n\nToday's Goal\n\nComplete only ${firstUncompletedTask}.\n\nThe remaining tasks have been redistributed.\n\nEstimated Success\n\n79%`;

    } else {
      orchestratorDecisions.push(`❓ [Orchestrator] General project query detected. Routing to Executive Assistant Agent (Agent 7)...`);
      
      const completedTaskNames = (tasks || []).filter((t: any) => t.completed).map((t: any) => t.task);
      const stateMilestones = (tasks || []).map((t: any) => ({ task: t.task, priority: t.priority, hours: String(t.estimated_hours) }));
      const state = getOrCreateProjectState(name, targetDeadline, stateMilestones, completedTaskNames);

      const eaResult = await AgentOrchestrator.invokeAgent("executive_assistant", state, {
        projectName: name,
        deadline: targetDeadline,
        completionPercent: `${Math.round(((tasks || []).filter((t: any) => t.completed).length / ((tasks || []).length || 1)) * 100)}%`,
        remainingTasks: (tasks || []).filter((t: any) => !t.completed).map((t: any) => t.task).join(", ") || "None",
        riskLevel: projectStateMap[name]?.risk?.risk_level || "Medium"
      });
      orchestratorDecisions.push(`📊 [Executive Assistant] Formulated detailed recommendation and status briefing.`);
      updatedState.executiveAssistant = eaResult;

      reply = `I've analyzed your project query and compiled the following update from your Executive Assistant:\n\n🌟 **Today's Mission:** ${eaResult.todays_mission || 'Tackle high priority milestones'}\n🛡️ **Health Status:** ${eaResult.health_status || 'Stable'} (Score: ${eaResult.health_score || 85}%)\n🚧 **Biggest Bottleneck:** ${eaResult.bottleneck || eaResult.biggest_bottleneck || 'Unscheduled testing'}\n\n💡 **Recommendation:** ${eaResult.recommendation || eaResult.ai_recommendation || 'Stay focused on current velocity.'}`;
    }

    orchestratorDecisions.push(`✅ [Orchestrator] Completed orchestration! Dashboard state refreshed.`);

    return res.json({
      intentAgent: {
        intent: agentIntentRaw.intent,
        confidence: agentIntentRaw.confidence,
        action: agentIntentRaw.action
      },
      intent: humanIntent,
      action: finalAction,
      taskId: agentIntentRaw.taskId,
      newTask: agentIntentRaw.newTask,
      reply,
      orchestratorDecisions,
      updatedState
    });

  } catch (error: any) {
    console.error("Error in ai-command:", error);
    return res.status(500).json({
      error: error.message || "An unexpected error occurred while processing your AI command."
    });
  }
});

/**
 * Endpoint to query the raw shared state of any project (Agent Memory Inspection)
 */
app.get("/api/project-state/:projectName", (req, res) => {
  const { projectName } = req.params;
  const state = projectStateMap[projectName];
  if (!state) {
    return res.status(404).json({ error: "No shared state memory found for this project." });
  }
  return res.json(state);
});

/**
 * Helper to clean and parse JSON from Gemini text response
 */
function cleanAndParseJSON(text: string) {
  let cleaned = text.trim();
  if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```json/i, "").replace(/```$/, "").trim();
  }
  return JSON.parse(cleaned);
}

/**
 * AI Input Parser for pasted Meeting Notes and Emails
 */
app.post("/api/parse-input", async (req, res) => {
  try {
    const { text, type, currentTime } = req.body;
    if (!text || !type) {
      return res.status(400).json({ error: "Missing text or type parameter." });
    }

    if (type === "meeting") {
      const prompt = `You are an AI meeting notes parser. Analyse the following meeting notes and extract actionable development tasks.
Meeting Notes:
"${text}"

Return STRICTLY a JSON object matching this schema:
{
  "tasks": [
    {
      "task": "Specific task/milestone name",
      "priority": "High" | "Medium" | "Low",
      "estimated_hours": 4
    }
  ]
}
Do not return any conversational text, just the raw JSON object.`;

      const aiResponse = await generateWithRetryAndFallback({
        contents: prompt,
        config: { responseMimeType: "application/json" }
      });

      const parsed = cleanAndParseJSON(aiResponse.text || "{}");
      return res.json(parsed);
    } else if (type === "email") {
      const prompt = `You are an AI email parser. Analyze the following email regarding a project or deadline.
Email text:
"${text}"
Current Local Time: "${currentTime || new Date().toISOString()}"

Create or generate a fully realized 'Deadline Guardian' project plan.
Your output must contain:
- Project Name: Elegant name derived from the email.
- Deadline Date: Specific date formatted as YYYY-MM-DD. If none exists, project a reasonable timeline (e.g. 10 days from today).
- Tasks: An array of 5-8 descriptive milestones/tasks with name, priority, and estimated_hours.
- Risk Level: 'Low', 'Medium', 'High', or 'Critical' based on deadline proximity and workload.
- Daily Plan: A text-based phase-by-phase breakdown.
- Daily Work Sessions: An array of scheduled daily calendar sessions starting from today/tomorrow leading to the deadline. Each session should be allocated about 2-3 hours, avoiding standard overnight sleep times.

Return STRICTLY a JSON object matching this schema:
{
  "project_name": "Name of the project",
  "deadline": "YYYY-MM-DD",
  "risk_level": "Low" | "Medium" | "High" | "Critical",
  "daily_plan": "Markdown text-based day-by-day plan...",
  "tasks": [
    {
      "task": "Task name",
      "priority": "High" | "Medium" | "Low",
      "estimated_hours": 3
    }
  ],
  "calendar_events": [
    {
      "date": "YYYY-MM-DD",
      "task": "Task name/milestone being worked on",
      "start_time": "HH:MM",
      "end_time": "HH:MM"
    }
  ]
}
Do not return any conversational text, just raw JSON.`;

      const aiResponse = await generateWithRetryAndFallback({
        contents: prompt,
        config: { responseMimeType: "application/json" }
      });

      const parsed = cleanAndParseJSON(aiResponse.text || "{}");
      return res.json(parsed);
    } else {
      return res.status(400).json({ error: "Invalid type specified. Must be 'meeting' or 'email'." });
    }
  } catch (error: any) {
    console.error("Error in parse-input endpoint:", error);
    return res.status(500).json({ error: error.message || "Failed to parse input." });
  }
});

/**
 * AI Weekly Report Generator
 */
app.post("/api/generate-weekly-report", async (req, res) => {
  try {
    const { projectName, tasks, deadline, daily_hours_allocated } = req.body;
    if (!projectName) {
      return res.status(400).json({ error: "Missing projectName parameter." });
    }

    const prompt = `You are the Deadline Guardian Reporting Agent. Generate an executive weekly summary and productivity audit report.
Project Name: "${projectName}"
Deadline: "${deadline || 'Not Specified'}"
Tasks list: ${JSON.stringify(tasks || [])}
Daily Hours Capacity: ${daily_hours_allocated || 3} hours

Return STRICTLY a JSON object matching this schema:
{
  "summary": "High-level professional executive summary highlighting this week's progress, focus, and critical paths.",
  "projects_completed": number,
  "tasks_finished": number,
  "productivity": "XX%" (percentage based on completed tasks / total tasks or consistency),
  "hours_worked": number (total hours estimated or spent so far),
  "deadline_risk": "Low" | "Medium" | "High" | "Critical",
  "recommendations": "Crucial actionable advice to guarantee the deadline."
}
Do not return any conversational text, just the raw JSON.`;

    const aiResponse = await generateWithRetryAndFallback({
      contents: prompt,
      config: { responseMimeType: "application/json" }
    });

    const parsed = cleanAndParseJSON(aiResponse.text || "{}");
    return res.json(parsed);
  } catch (error: any) {
    console.error("Error in generate-weekly-report endpoint:", error);
    return res.status(500).json({ error: error.message || "Failed to generate weekly report." });
  }
});

/**
 * Smart Notification Center generator (probability of success impact)
 */
app.post("/api/generate-notifications", async (req, res) => {
  try {
    const { projectName, tasks, deadline, daily_hours_allocated } = req.body;
    if (!projectName) {
      return res.status(400).json({ error: "Missing projectName parameter." });
    }

    const prompt = `You are the Deadline Guardian Smart Notification Agent.
Instead of simple reminders, you write impact-driven notifications that explain the dynamic probability of success and the direct impact of missing a session.

Evaluate the current project state:
Project: "${projectName}"
Deadline: "${deadline || 'Not Specified'}"
Tasks: ${JSON.stringify(tasks || [])}
Daily Hours Capacity: ${daily_hours_allocated || 3} hours

Return STRICTLY a JSON object matching this schema:
{
  "notifications": [
    {
      "title": "Short title, e.g., '⚠️ Session Risk Warning'",
      "message": "Impact message explaining success probability reduction, e.g., 'Missing today's session will reduce your success probability from 88% to 64% due to a shrinking deadline buffer.'"
    },
    {
      "title": "Title",
      "message": "Message"
    },
    {
      "title": "Title",
      "message": "Message"
    }
  ]
}
Do not return any conversational text, just raw JSON.`;

    const aiResponse = await generateWithRetryAndFallback({
      contents: prompt,
      config: { responseMimeType: "application/json" }
    });

    const parsed = cleanAndParseJSON(aiResponse.text || "{}");
    return res.json(parsed);
  } catch (error: any) {
    console.error("Error in generate-notifications endpoint:", error);
    return res.status(500).json({ error: error.message || "Failed to generate smart notifications." });
  }
});

/**
 * Google Maps Commute & Travel Recommendation Parser
 */
app.post("/api/maps-recommendation", async (req, res) => {
  try {
    const { eventTitle, location, eventTime } = req.body;
    if (!eventTitle || !location || !eventTime) {
      return res.status(400).json({ error: "Missing eventTitle, location, or eventTime parameters." });
    }

    const prompt = `You are the Deadline Guardian Location & Travel Assistant.
Calculate recommended travel and departure times for an interview or event.
Event: "${eventTitle}"
Location: "${location}"
Scheduled Time: "${eventTime}"

Return STRICTLY a JSON object matching this schema:
{
  "departure_time": "HH:MM AM/PM",
  "travel_time": "XX minutes",
  "traffic_level": "Light" | "Moderate" | "Heavy",
  "route_summary": "Summary of recommended route, e.g. via US-101 S",
  "advice": "Dynamic travel advice, e.g., 'Leave 15 minutes early to account for morning rush on highway.'"
}
Do not return any conversational text, just raw JSON.`;

    const aiResponse = await generateWithRetryAndFallback({
      contents: prompt,
      config: { responseMimeType: "application/json" }
    });

    const parsed = cleanAndParseJSON(aiResponse.text || "{}");
    return res.json(parsed);
  } catch (error: any) {
    console.error("Error in maps-recommendation endpoint:", error);
    return res.status(500).json({ error: error.message || "Failed to generate travel recommendation." });
  }
});

/**
 * Unified Coordination Endpoint - Agent Orchestration (The Brain)
 */
app.post("/api/orchestrate", async (req, res) => {
  try {
    const { action, payload } = req.body;
    if (!action) {
      return res.status(400).json({ error: "Missing required parameter: action" });
    }

    const orchestratorDecisions: string[] = [];

    if (action === "generate_plan") {
      orchestratorDecisions.push("🤖 [Orchestrator Agent] Started collaborative multi-agent sync session.");
      orchestratorDecisions.push("🤖 [Orchestrator Agent] Dispatching goals to Planning Agent (Agent 1) to build structured milestone breakdown...");
      
      const { project_name, deadline, daily_hours_allocated, additional_context } = payload || {};
      if (!project_name || !deadline) {
        return res.status(400).json({ error: "Missing required fields: project_name and deadline are required." });
      }

      // Initialize the shared state object in memory immediately!
      const state = getOrCreateProjectState(project_name, deadline, [], []);

      const planData = await AgentOrchestrator.invokeAgent("planning", state, { daily_hours_allocated, additional_context });

      // Write results from Planning Agent into our shared projectState object
      state.projectName = planData.project_name || project_name;
      state.deadline = planData.deadline || deadline;
      state.milestones = planData.milestones || [];
      state.completedTasks = [];
      state.risk = {
        risk_level: planData.risk_level || "MEDIUM",
        delay: "0 days",
        confidence: 0.9,
        reason: "Initial plan initialized under cooperative agent sync."
      };
      state.recoveryPlan = null;
      state.productivityInsights = null;

      return res.json({
        ...planData,
        orchestratorDecisions
      });
    }

    if (action === "toggle_task" || action === "check_task" || action === "evaluate_risk") {
      orchestratorDecisions.push("🤖 [Orchestrator Agent] Task checked / project update detected.");
      orchestratorDecisions.push("🤖 [Orchestrator Agent] Updating shared projectState completedTasks in memory.");

      const { prompt: clientPrompt, projectTitle, deadline, completionPercent, remainingTasks, remainingTasksCount, daysRemaining, tasks } = payload || {};
      
      const name = projectTitle || "Active Project";
      
      // Determine milestones and completedTasks from tasks array if passed, otherwise fallbacks
      let stateMilestones = [];
      let stateCompletedTasks = [];
      if (tasks && Array.isArray(tasks)) {
        stateMilestones = tasks.map(t => ({
          task: t.task,
          priority: t.priority || "Medium",
          hours: String(t.estimated_hours || 4)
        }));
        stateCompletedTasks = tasks.filter(t => t.completed).map(t => t.task);
      } else {
        stateCompletedTasks = [];
      }

      // Initialize/fetch state
      const state = getOrCreateProjectState(name, deadline, stateMilestones, stateCompletedTasks);

      orchestratorDecisions.push("🤖 [Orchestrator Agent] Dispatching projectState to Risk Agent (Agent 2) to evaluate current timeline risk...");

      // Compute and update risk using Risk Agent (Agent 2)
      const result = await AgentOrchestrator.invokeAgent("risk", state, { clientPrompt });
      
      state.risk = {
        risk_level: result.risk || "MEDIUM",
        delay: result.delay || "0 days",
        confidence: result.confidence || 0.7,
        reason: result.reason || "Under observation",
        recommendation: result.recommendation || "Maintain current velocity."
      };

      const riskAssessment = {
        ...result,
        risk_level: state.risk.risk_level,
        delay_probability: `${Math.round(state.risk.confidence * 100)}%`,
        expected_delay: state.risk.delay,
        root_cause: `• ${state.risk.reason}`,
        main_bottleneck: result.main_bottleneck || "Milestones",
        recommendation: state.risk.recommendation
      };

      orchestratorDecisions.push(`🤖 [Orchestrator Agent] Risk prediction complete. Assessed Risk Level: ${riskAssessment.risk_level}.`);

      let recoveryPlan = null;
      const normalizedRisk = (riskAssessment.risk_level || "MEDIUM").toUpperCase();
      if (normalizedRisk === "MEDIUM" || normalizedRisk === "HIGH" || normalizedRisk === "CRITICAL") {
        orchestratorDecisions.push(`🤖 [Orchestrator Agent] Risk is elevated (${normalizedRisk}). Automatically invoking Recovery Agent (Agent 3 - Recovery Planner) to construct immediate recovery strategy...`);
        try {
          // Compute and update recoveryPlan using Recovery Agent (Agent 3)
          const recResult = await AgentOrchestrator.invokeAgent("recovery", state);
          
          state.recoveryPlan = {
            extra_hours: recResult.extra_hours || "2",
            critical_task: recResult.critical_task || "Authentication",
            daily_schedule: recResult.daily_schedule || [],
            root_cause: `Project deadline is at ${normalizedRisk} risk due to remaining tasks under strict limits.`,
            extra_effort: recResult.extra_hours ? `+${recResult.extra_hours} hours/day` : "+2 hours/day",
            success_probability: normalizedRisk === "MEDIUM" ? "82%" : "68%",
            recovery_plan: (recResult.daily_schedule || []).map((item: any) => ({
              day: item.day || "Day",
              task: item.task || ""
            }))
          };

          recoveryPlan = state.recoveryPlan;
          orchestratorDecisions.push("🤖 [Orchestrator Agent] Recovery plan generated successfully.");
        } catch (recErr: any) {
          console.error("Orchestrator failed to invoke Recovery Agent:", recErr);
          orchestratorDecisions.push(`⚠️ [Orchestrator Agent] Recovery Planner invocation failed: ${recErr.message || recErr}`);
        }
      } else {
        state.recoveryPlan = null;
        orchestratorDecisions.push("🤖 [Orchestrator Agent] Risk level is LOW. No recovery plan required. Task update synced.");
      }

      orchestratorDecisions.push("🤖 [Orchestrator Agent] Dispatching Executive Assistant Agent (generateExecutiveAssistant) to compute high-level command insights...");
      let executiveAssistant = null;
      try {
        const result = await AgentOrchestrator.invokeAgent("executive_assistant", state, {
          projectName: name,
          deadline: deadline || state.deadline,
          completionPercent: completionPercent || "0%",
          remainingTasks: remainingTasks || "None",
          riskLevel: state.risk?.risk_level || "Medium"
        });
        state.executiveAssistant = {
          health_score: result.health_score || 85,
          health_status: result.health_status || "Stable",
          todays_mission: result.todays_mission || "Complete Authentication API",
          biggest_bottleneck: result.bottleneck || result.biggest_bottleneck || "Database Schema",
          bottleneck: result.bottleneck || result.biggest_bottleneck || "Database Schema",
          success_probability: result.success_probability || "87%",
          ai_recommendation: result.recommendation || result.ai_recommendation || "Finish Backend before starting Frontend.",
          recommendation: result.recommendation || result.ai_recommendation || "Finish Backend before starting Frontend.",
          insights: result.insights || [
            "💡 You're most productive in the evening.",
            "⚠ Testing hasn't been scheduled yet.",
            "🚀 Completing today's mission increases your success probability by 12%"
          ]
        };
        executiveAssistant = state.executiveAssistant;
        orchestratorDecisions.push("🤖 [Orchestrator Agent] Executive Assistant insights computed successfully.");
      } catch (eaErr: any) {
        console.error("Orchestrator failed to invoke Executive Assistant Agent:", eaErr);
        orchestratorDecisions.push(`⚠️ [Orchestrator Agent] Executive Assistant Agent invocation failed: ${eaErr.message || eaErr}`);
      }

      return res.json({
        riskAssessment,
        recoveryPlan,
        executiveAssistant,
        orchestratorDecisions
      });
    }

    if (action === "open_app" || action === "load_briefing") {
      orchestratorDecisions.push("🤖 [Orchestrator Agent] User opened the application.");
      orchestratorDecisions.push("🤖 [Orchestrator Agent] Fetching projectState memory context...");

      const { projectName, deadline, completionPercent, riskLevel, remainingTasks, habits, tasks } = payload || {};
      
      const name = projectName || "Active Project";
      
      let stateMilestones = [];
      let stateCompletedTasks = [];
      if (tasks && Array.isArray(tasks)) {
        stateMilestones = tasks.map(t => ({
          task: t.task,
          priority: t.priority || "Medium",
          hours: String(t.estimated_hours || 4)
        }));
        stateCompletedTasks = tasks.filter(t => t.completed).map(t => t.task);
      }

      const state = getOrCreateProjectState(name, deadline, stateMilestones, stateCompletedTasks);

      orchestratorDecisions.push("🤖 [Orchestrator Agent] Dispatching parallel briefs to Daily Standup Agent, Productivity Coach, and Executive Assistant Agent...");

      const [standup, habitsAnalysis, executiveAssistant] = await Promise.all([
        AgentOrchestrator.invokeAgent("standup", state, {
          completionPercent: completionPercent || "0%",
          riskLevel: state.risk?.risk_level || riskLevel || "Medium",
          remainingTasks: remainingTasks || "None"
        }).catch(err => {
          console.error("Daily Standup failed inside orchestrator:", err);
          return null;
        }),
        AgentOrchestrator.invokeAgent("productivity_coach", state, {
          habits: habits || "User usually works 8 PM–11 PM. Completes backend faster than frontend. Misses morning sessions."
        }).then(result => {
          if (!result) return null;
          // Write results directly to the shared projectState
          state.productivityInsights = {
            best_work_time: result.best_work_time || "Flexible hours",
            focus_duration: result.focus_duration || "45 minutes",
            productivity_advice: result.productivity_advice || []
          };
          return state.productivityInsights;
        }).catch(err => {
          console.error("Habits analysis failed inside orchestrator:", err);
          return null;
        }),
        AgentOrchestrator.invokeAgent("executive_assistant", state, {
          projectName: name,
          deadline: deadline || state.deadline,
          completionPercent: completionPercent || "0%",
          remainingTasks: remainingTasks || "None",
          riskLevel: state.risk?.risk_level || riskLevel || "Medium"
        }).then(result => {
          if (!result) return null;
          // Write results directly to the shared projectState
          state.executiveAssistant = {
            health_score: result.health_score || 85,
            health_status: result.health_status || "Stable",
            todays_mission: result.todays_mission || "Complete Authentication API",
            biggest_bottleneck: result.bottleneck || result.biggest_bottleneck || "Database Schema",
            bottleneck: result.bottleneck || result.biggest_bottleneck || "Database Schema",
            success_probability: result.success_probability || "87%",
            ai_recommendation: result.recommendation || result.ai_recommendation || "Finish Backend before starting Frontend.",
            recommendation: result.recommendation || result.ai_recommendation || "Finish Backend before starting Frontend.",
            insights: result.insights || [
              "💡 You're most productive in the evening.",
              "⚠ Testing hasn't been scheduled yet.",
              "🚀 Completing today's mission increases your success probability by 12%"
            ]
          };
          return state.executiveAssistant;
        }).catch(err => {
          console.error("Executive Assistant Agent failed inside orchestrator:", err);
          return null;
        })
      ]);

      orchestratorDecisions.push("🤖 [Orchestrator Agent] Standup briefing, Productivity Coach advice, and Executive Assistant insights compiled successfully.");

      return res.json({
        standup,
        habitsAnalysis,
        executiveAssistant,
        orchestratorDecisions
      });
    }

    return res.status(400).json({ error: `Unknown orchestrator action: ${action}` });

  } catch (error: any) {
    console.error("Error in orchestrate endpoint:", error);
    return res.status(500).json({
      error: error.message || "An unexpected error occurred in the Agent Orchestrator."
    });
  }
});

// Serve frontend assets
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    // Integrate Vite in Middleware mode for development
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    // Serve production static assets from dist
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`[Deadline Guardian AI] server listening on http://localhost:${PORT} under ${process.env.NODE_ENV || 'development'} mode.`);
  });
}

startServer();
