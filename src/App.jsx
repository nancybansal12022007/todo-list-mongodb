import { useEffect, useRef, useState } from "react";
import "./App.css";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";
function toDateTimeLocal(value) {
  if (!value) return "";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return localDate.toISOString().slice(0, 16);
}

function App() {
  const [todos, setTodos] = useState([]);
  const [taskText, setTaskText] = useState("");
  const [priority, setPriority] = useState("Medium");
  const [imageUrl, setImageUrl] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [reminderEnabled, setReminderEnabled] = useState(false);
  const [reminderDate, setReminderDate] = useState("");
  const [currentTime, setCurrentTime] = useState(new Date());

  const [editingTaskId, setEditingTaskId] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [notice, setNotice] = useState("");

  // Prevent a due reminder from beeping every second.
  const soundedReminderIds = useRef(new Set());

  useEffect(() => {
    loadTasks();
  }, []);

  useEffect(() => {
    const intervalId = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(intervalId);
  }, []);

  async function loadTasks() {
    try {
      const response = await fetch(`${API_URL}/tasks`);
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Could not load tasks.");
      }

      setTodos(data);
    } catch (error) {
      setErrorMessage(
        `${error.message} Make sure the backend is running on port 5000.`
      );
    }
  }

  async function findRelatedMedia(endpoint, query) {
    const url = new URL(`${API_URL}${endpoint}`);
    url.searchParams.set("q", query);

    const response = await fetch(url);
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.message || "Could not find related media.");
    }

    return data.url || "";
  }

  async function findImage(query) {
    try {
      return await findRelatedMedia("/media/image", query);
    } catch (error) {
      console.warn("Image search:", error.message);
      return "";
    }
  }

  async function findVideo(query) {
    try {
      return await findRelatedMedia("/media/video", query);
    } catch (error) {
      console.warn("Video search:", error.message);
      return "";
    }
  }

  async function playBeep() {
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;

      const context = new AudioContext();
      if (context.state === "suspended") await context.resume();

      const oscillator = context.createOscillator();
      const gain = context.createGain();

      oscillator.type = "sine";
      oscillator.frequency.value = 880;
      gain.gain.value = 0.15;

      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start();

      oscillator.stop(context.currentTime + 0.45);
      oscillator.onended = () => context.close();
    } catch (error) {
      console.warn("Could not play reminder sound:", error);
    }
  }

  // Sound once when an unfinished task's reminder time is reached.
  useEffect(() => {
    const now = currentTime.getTime();

    todos.forEach((task) => {
      if (!task.reminderEnabled || !task.reminderAt || task.completed) return;

      const dueTime = new Date(task.reminderAt).getTime();
      if (
        dueTime <= now &&
        !soundedReminderIds.current.has(task._id)
      ) {
        soundedReminderIds.current.add(task._id);
        playBeep();
      }
    });
  }, [currentTime, todos]);

  function resetForm() {
    setEditingTaskId(null);
    setTaskText("");
    setPriority("Medium");
    setImageUrl("");
    setVideoUrl("");
    setReminderEnabled(false);
    setReminderDate("");
    setErrorMessage("");
    setNotice("");
  }

  function startEditing(task) {
    setEditingTaskId(task._id);
    setTaskText(task.title || "");
    setPriority(task.priority || "Medium");
    setImageUrl(task.imageUrl || "");
    setVideoUrl(task.videoUrl || "");
    setReminderEnabled(Boolean(task.reminderEnabled));
    setReminderDate(toDateTimeLocal(task.reminderAt));
    setErrorMessage("");
    setNotice("Editing task. Change its title to search for new related media.");

    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleSaveTask(event) {
    event.preventDefault();

    const title = taskText.trim();
    if (!title) {
      setErrorMessage("Enter a task title first.");
      return;
    }

    if (reminderEnabled && !reminderDate) {
      setErrorMessage("Choose a date and time for the reminder.");
      return;
    }

    setIsSaving(true);
    setErrorMessage("");
    setNotice("");

    try {
      const originalTask = editingTaskId
        ? todos.find((task) => task._id === editingTaskId)
        : null;

      const titleChanged =
        originalTask &&
        title.toLowerCase() !== originalTask.title.trim().toLowerCase();

      let resolvedImageUrl = imageUrl.trim();
      let resolvedVideoUrl = videoUrl.trim();

      if (!editingTaskId) {
        // For a new task, search for media when the URL fields are blank.
        const [image, video] = await Promise.all([
          resolvedImageUrl ? Promise.resolve(resolvedImageUrl) : findImage(title),
          resolvedVideoUrl ? Promise.resolve(resolvedVideoUrl) : findVideo(title),
        ]);

        resolvedImageUrl = image;
        resolvedVideoUrl = video;
      } else if (titleChanged && originalTask) {
        // If a title changes, refresh existing media unless the user replaced
        // that media URL manually in the form.
        const imageWasNotManuallyChanged =
          resolvedImageUrl === (originalTask.imageUrl || "");
        const videoWasNotManuallyChanged =
          resolvedVideoUrl === (originalTask.videoUrl || "");

        const [image, video] = await Promise.all([
          imageWasNotManuallyChanged ? findImage(title) : Promise.resolve(resolvedImageUrl),
          videoWasNotManuallyChanged ? findVideo(title) : Promise.resolve(resolvedVideoUrl),
        ]);

        resolvedImageUrl = image;
        resolvedVideoUrl = video;
      }

      const taskData = {
        title,
        completed: originalTask?.completed ?? false,
        priority,
        imageUrl: resolvedImageUrl,
        videoUrl: resolvedVideoUrl,
        reminderEnabled,
        reminderAt:
          reminderEnabled && reminderDate
            ? new Date(reminderDate).toISOString()
            : null,
      };

      const isEditing = Boolean(editingTaskId);
      const response = await fetch(
        isEditing ? `${API_URL}/tasks/${editingTaskId}` : `${API_URL}/tasks`,
        {
          method: isEditing ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(taskData),
        }
      );

      const savedTask = await response.json();

      if (!response.ok) {
        throw new Error(savedTask.message || "Could not save the task.");
      }

      if (isEditing) {
        setTodos((tasks) =>
          tasks.map((task) => (task._id === editingTaskId ? savedTask : task))
        );
        setNotice("Task updated.");
      } else {
        setTodos((tasks) => [savedTask, ...tasks]);
        setNotice("Task added.");
      }

      setEditingTaskId(null);
      setTaskText("");
      setPriority("Medium");
      setImageUrl("");
      setVideoUrl("");
      setReminderEnabled(false);
      setReminderDate("");
    } catch (error) {
      setErrorMessage(error.message || "Could not save the task.");
    } finally {
      setIsSaving(false);
    }
  }

  async function toggleTask(task) {
    const nextCompleted = !task.completed;

    try {
      const response = await fetch(`${API_URL}/tasks/${task._id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ completed: nextCompleted }),
      });

      const updatedTask = await response.json();

      if (!response.ok) {
        throw new Error(updatedTask.message || "Could not update task.");
      }

      setTodos((tasks) =>
        tasks.map((item) => (item._id === task._id ? updatedTask : item))
      );

      // Play a beep when the user marks a task done.
      if (nextCompleted) await playBeep();
    } catch (error) {
      setErrorMessage(error.message);
    }
  }

  async function deleteTask(id) {
    try {
      const response = await fetch(`${API_URL}/tasks/${id}`, {
        method: "DELETE",
      });
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Could not delete task.");
      }

      setTodos((tasks) => tasks.filter((task) => task._id !== id));

      if (editingTaskId === id) resetForm();
    } catch (error) {
      setErrorMessage(error.message);
    }
  }

  function getTimeLeft(reminderAt) {
    if (!reminderAt) return "No reminder";

    const difference = new Date(reminderAt).getTime() - currentTime.getTime();
    if (difference <= 0) return "Reminder time reached";

    const hours = Math.floor(difference / 3600000);
    const minutes = Math.floor((difference % 3600000) / 60000);
    const seconds = Math.floor((difference % 60000) / 1000);

    return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(
      2,
      "0"
    )}:${String(seconds).padStart(2, "0")}`;
  }

  return (
    <main className="app-shell">
      <div className="todo-container">
        <header className="page-header">
          <div>
            <p className="eyebrow">PLAN YOUR DAY</p>
            <h1 className="app-title">Todo App</h1>
            <p className="subtitle">A little progress adds up to a lot.</p>
          </div>

          <div className="date-chip">
            <span className="date-chip-label">TODAY</span>
            <strong>{currentTime.toLocaleDateString(undefined, {
              weekday: "short",
              month: "short",
              day: "numeric",
            })}</strong>
          </div>
        </header>

        <form className="task-panel" onSubmit={handleSaveTask}>
          <div className="panel-heading">
            <div>
              <h2>{editingTaskId ? "Edit your task" : "Create a task"}</h2>
              <p>
                {editingTaskId
                  ? "Change the title to find fresh related media."
                  : "Add a task and we’ll look for related media."}
              </p>
            </div>
            {editingTaskId && <span className="editing-badge">EDITING</span>}
          </div>

          <div className="task-input-row">
            <label className="visually-hidden" htmlFor="task-title">
              Task title
            </label>
            <input
              id="task-title"
              className="task-input"
              value={taskText}
              onChange={(event) => setTaskText(event.target.value)}
              placeholder="What do you need to do?"
              maxLength={200}
            />

            <label className="visually-hidden" htmlFor="task-priority">
              Priority
            </label>
            <select
              id="task-priority"
              className="priority-select"
              value={priority}
              onChange={(event) => setPriority(event.target.value)}
            >
              <option value="Low">Low priority</option>
              <option value="Medium">Medium priority</option>
              <option value="High">High priority</option>
            </select>

            <button className="add-btn" type="submit" disabled={isSaving}>
              {isSaving
                ? "Searching & saving…"
                : editingTaskId
                  ? "Save changes"
                  : "Add task"}
            </button>
          </div>

          <div className="url-row">
            <label className="field">
              <span>Image URL <small>(optional override)</small></span>
              <input
                className="url-input"
                type="url"
                value={imageUrl}
                onChange={(event) => setImageUrl(event.target.value)}
                placeholder="Automatically searched if blank"
              />
            </label>

            <label className="field">
              <span>Video URL <small>(optional override)</small></span>
              <input
                className="url-input"
                type="url"
                value={videoUrl}
                onChange={(event) => setVideoUrl(event.target.value)}
                placeholder="Automatically searched if blank"
              />
            </label>
          </div>

          <div className="reminder-row">
            <label className="reminder-label">
              <input
                type="checkbox"
                checked={reminderEnabled}
                onChange={(event) => setReminderEnabled(event.target.checked)}
              />
              <span>Set a reminder</span>
            </label>

            <input
              className="datetime-input"
              type="datetime-local"
              value={reminderDate}
              disabled={!reminderEnabled}
              onChange={(event) => setReminderDate(event.target.value)}
            />

            {editingTaskId && (
              <button
                className="cancel-btn"
                type="button"
                onClick={resetForm}
                disabled={isSaving}
              >
                Cancel
              </button>
            )}
          </div>

          {errorMessage && <p className="form-message error-message">{errorMessage}</p>}
          {notice && !errorMessage && (
            <p className="form-message success-message">{notice}</p>
          )}
        </form>

        <section className="status-panel" aria-label="Current date and time">
          <div>
            <span className="status-label">CURRENT TIME</span>
            <strong>{currentTime.toLocaleTimeString()}</strong>
          </div>
          <div className="status-date">
            <span className="status-label">DATE</span>
            <strong>{currentTime.toLocaleDateString()}</strong>
          </div>
        </section>

        <section className="tasks-section">
          <div className="tasks-heading">
            <div>
              <p className="eyebrow">YOUR LIST</p>
              <h2>Your tasks <span>{todos.length}</span></h2>
            </div>
          </div>

          {todos.length === 0 ? (
            <div className="empty-box">
              <div className="empty-icon">✓</div>
              <h3>No tasks yet</h3>
              <p>Add your first task above to get started.</p>
            </div>
          ) : (
            <div className="todo-grid">
              {todos.map((task) => (
                <article
                  className={`todo-card ${task.completed ? "is-completed" : ""}`}
                  key={task._id}
                >
                  <div className="todo-card-top">
                    <label className="task-check">
                      <input
                        type="checkbox"
                        checked={Boolean(task.completed)}
                        onChange={() => toggleTask(task)}
                        aria-label={`Mark ${task.title} ${
                          task.completed ? "not done" : "done"
                        }`}
                      />
                      <span className="custom-check" />
                    </label>

                    <span className={`priority-badge priority-${task.priority?.toLowerCase()}`}>
                      {task.priority || "Medium"}
                    </span>
                  </div>

                  <h3 className="task-title">{task.title}</h3>

                  {task.reminderEnabled && task.reminderAt && (
                    <div className="reminder-box">
                      <div>
                        <strong>Reminder</strong>
                        <span>{new Date(task.reminderAt).toLocaleString()}</span>
                      </div>
                      <span className="countdown">{getTimeLeft(task.reminderAt)}</span>
                    </div>
                  )}

                  {(task.imageUrl || task.videoUrl) && (
                    <div className="media-grid">
                      {task.imageUrl && (
                        <img
                          className="task-image"
                          src={task.imageUrl}
                          alt={`Related to ${task.title}`}
                          loading="lazy"
                          onError={(event) => {
                            event.currentTarget.style.display = "none";
                          }}
                        />
                      )}

                      {task.videoUrl && (
                        <video
                          className="task-video"
                          src={task.videoUrl}
                          controls
                          playsInline
                          preload="metadata"
                        >
                          Your browser does not support video playback.
                        </video>
                      )}
                    </div>
                  )}

                  {!task.imageUrl && !task.videoUrl && (
                    <p className="media-note">
                      No related media was found for this task.
                    </p>
                  )}

                  <div className="todo-actions">
                    <button
                      className="modify-btn"
                      type="button"
                      onClick={() => startEditing(task)}
                    >
                      Modify
                    </button>
                    <button
                      className="delete-btn"
                      type="button"
                      onClick={() => deleteTask(task._id)}
                    >
                      Delete
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

export default App;