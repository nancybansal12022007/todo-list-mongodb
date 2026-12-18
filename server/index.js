const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const dotenv = require("dotenv");
const Task = require("./models/Task");

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json({ limit: "1mb" }));

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

// Pixabay video search. The key stays on the server.
app.get("/media/video", async (req, res) => {
  const apiKey = process.env.PIXABAY_API_KEY;
  const query = String(req.query.q || "").trim().slice(0, 100);

  if (!apiKey) {
    return res.status(503).json({
      message: "Add PIXABAY_API_KEY to server/.env and restart the backend.",
    });
  }

  if (!query) {
    return res.status(400).json({ message: "A search query is required." });
  }

  try {
    const url = new URL("https://pixabay.com/api/videos/");
    url.searchParams.set("key", apiKey);
    url.searchParams.set("q", query);
    url.searchParams.set("per_page", "12");
    url.searchParams.set("safesearch", "true");

    const response = await fetch(url);

    if (!response.ok) {
      return res.status(502).json({ message: "Pixabay video search failed." });
    }

    const data = await response.json();
    const hits = Array.isArray(data.hits) ? data.hits : [];

    if (hits.length === 0) {
      return res.json({ url: "" });
    }

    // Prefer short clips when Pixabay provides duration information.
    const shortHits = hits.filter(
      (hit) => Number(hit.duration) > 0 && Number(hit.duration) <= 60
    );
    const choices = shortHits.length ? shortHits : hits;
    const hit = choices[Math.floor(Math.random() * choices.length)];

    const videoUrl =
      hit.videos?.medium?.url ||
      hit.videos?.small?.url ||
      hit.videos?.large?.url ||
      "";

    res.json({ url: videoUrl });
  } catch (error) {
    console.error("Pixabay search error:", error.message);
    res.status(502).json({ message: "Could not search Pixabay videos." });
  }
});

// Unsplash image search. The key stays on the server.
app.get("/media/image", async (req, res) => {
  const accessKey = process.env.UNSPLASH_ACCESS_KEY;
  const query = String(req.query.q || "").trim().slice(0, 100);

  if (!accessKey) {
    return res.status(503).json({
      message: "Add UNSPLASH_ACCESS_KEY to server/.env and restart the backend.",
    });
  }

  if (!query) {
    return res.status(400).json({ message: "A search query is required." });
  }

  try {
    const url = new URL("https://api.unsplash.com/photos/random");
    url.searchParams.set("query", query);
    url.searchParams.set("orientation", "landscape");
    url.searchParams.set("content_filter", "high");

    const response = await fetch(url, {
      headers: { Authorization: `Client-ID ${accessKey}` },
    });

    if (!response.ok) {
      return res.status(502).json({ message: "Unsplash image search failed." });
    }

    const data = await response.json();
    res.json({ url: data?.urls?.regular || "" });
  } catch (error) {
    console.error("Unsplash search error:", error.message);
    res.status(502).json({ message: "Could not search Unsplash images." });
  }
});

// List tasks
app.get("/tasks", async (_req, res) => {
  try {
    const tasks = await Task.find().sort({ createdAt: -1 });
    res.json(tasks);
  } catch (error) {
    res.status(500).json({ message: "Could not load tasks." });
  }
});

// Create a task
app.post("/tasks", async (req, res) => {
  try {
    const task = await Task.create({
      title: req.body.title,
      completed: false,
      priority: req.body.priority,
      reminderEnabled: req.body.reminderEnabled,
      reminderAt: req.body.reminderAt || null,
      imageUrl: req.body.imageUrl || "",
      videoUrl: req.body.videoUrl || "",
    });

    res.status(201).json(task);
  } catch (error) {
    res.status(400).json({ message: error.message || "Could not create task." });
  }
});

// Update a task
app.put("/tasks/:id", async (req, res) => {
  const allowedFields = [
    "title",
    "completed",
    "priority",
    "reminderAt",
    "reminderEnabled",
    "imageUrl",
    "videoUrl",
  ];

  const updates = {};
  for (const field of allowedFields) {
    if (field in req.body) updates[field] = req.body[field];
  }

  try {
    const task = await Task.findByIdAndUpdate(req.params.id, updates, {
      new: true,
      runValidators: true,
    });

    if (!task) {
      return res.status(404).json({ message: "Task not found." });
    }

    res.json(task);
  } catch (error) {
    res.status(400).json({ message: error.message || "Could not update task." });
  }
});

// Delete a task
app.delete("/tasks/:id", async (req, res) => {
  try {
    const task = await Task.findByIdAndDelete(req.params.id);

    if (!task) {
      return res.status(404).json({ message: "Task not found." });
    }

    res.json({ message: "Task deleted." });
  } catch (error) {
    res.status(400).json({ message: "Could not delete task." });
  }
});

async function startServer() {
  if (!process.env.MONGODB_URI) {
    console.error("Missing MONGODB_URI in server/.env");
    process.exit(1);
  }

  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MongoDB connected");

    app.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
    });
  } catch (error) {
    console.error("MongoDB connection error:", error.message);
    process.exit(1);
  }
}

startServer();