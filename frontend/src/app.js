export function createApp({
  document: doc = globalThis.document,
  fetch: fetchImpl = globalThis.fetch?.bind(globalThis),
} = {}) {
  if (!doc) throw new Error("A document is required to start the to-do app.");
  if (!fetchImpl) throw new Error("fetch is required to start the to-do app.");

  const root = doc.getElementById("app");
  if (!root) throw new Error("The to-do app needs an #app element.");

  let todos = [];
  let editingId = null;
  let filter = "all";
  let draggedId = null;

  root.innerHTML = `
    <div class="head">
      <h1>To-dos</h1>
      <p class="remaining" role="status"></p>
    </div>
    <div class="bar">
      <div class="filters">
        <button type="button" class="filter active" data-filter="all" aria-pressed="true">All</button>
        <button type="button" class="filter" data-filter="active" aria-pressed="false">Active</button>
        <button type="button" class="filter" data-filter="done" aria-pressed="false">Done</button>
      </div>
      <button type="button" class="clear-done" disabled>Clear done</button>
    </div>
    <p class="error" role="alert" hidden></p>
    <ul class="todos"></ul>
    <form class="add">
      <input name="title" placeholder="What needs doing?" aria-label="New to-do" autocomplete="off">
      <button type="submit">Add</button>
    </form>
  `;

  const remaining = root.querySelector(".remaining");
  const error = root.querySelector(".error");
  const list = root.querySelector(".todos");
  const filterButtons = [...root.querySelectorAll(".filter")];
  const clearDone = root.querySelector(".clear-done");
  const addForm = root.querySelector("form.add");
  const addInput = addForm.querySelector('input[name="title"]');

  function showError(message) {
    error.textContent = message;
    error.hidden = false;
  }

  function clearError() {
    error.textContent = "";
    error.hidden = true;
  }

  function errorMessage(fallback, failure) {
    if (failure && typeof failure.message === "string" && failure.message) {
      return failure.message;
    }
    return fallback;
  }

  async function failureFrom(response, fallback) {
    try {
      const body = await response.json();
      if (body && typeof body.detail === "string") return body.detail;
    } catch {
      // A failed request may not carry a JSON body.
    }
    return fallback;
  }

  async function request(url, options, fallback) {
    const response = await fetchImpl(url, options);
    if (!response.ok) {
      throw new Error(await failureFrom(response, fallback));
    }
    return response;
  }

  function jsonOptions(method, body) {
    return {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    };
  }

  function setFilter(next) {
    if (filter === next) return;
    filter = next;
    editingId = null;
    render();
  }

  function visibleTodos() {
    if (filter === "active") return todos.filter((todo) => !todo.done);
    if (filter === "done") return todos.filter((todo) => todo.done);
    return todos;
  }

  function emptyMessage() {
    if (filter === "active") return "No active to-dos";
    if (filter === "done") return "No done to-dos";
    return "No to-dos yet";
  }

  function renderEmptyState(empty) {
    const existing = root.querySelector(".empty");
    if (!empty) {
      existing?.remove();
      return;
    }
    if (existing) {
      existing.textContent = emptyMessage();
      return;
    }
    const message = doc.createElement("p");
    message.className = "empty";
    message.textContent = emptyMessage();
    list.before(message);
  }

  function render() {
    const left = todos.filter((todo) => !todo.done).length;
    remaining.textContent = left === 0 ? "Nothing left" : `${left} left`;
    for (const button of filterButtons) {
      const selected = button.dataset.filter === filter;
      button.classList.toggle("active", selected);
      button.setAttribute("aria-pressed", String(selected));
    }
    clearDone.disabled = !todos.some((todo) => todo.done);
    const visible = visibleTodos();
    list.replaceChildren(...visible.map(renderRow));
    renderEmptyState(visible.length === 0);
  }

  function clearDragState() {
    draggedId = null;
    for (const row of list.querySelectorAll("li.dragging, li.drag-over")) {
      row.classList.remove("dragging", "drag-over");
    }
  }

  function renderHandle(todo) {
    const handle = doc.createElement("span");
    handle.className = "handle";
    handle.textContent = "⋮⋮";
    handle.setAttribute("aria-hidden", "true");

    const enabled = filter === "all" && editingId !== todo.id;
    handle.draggable = enabled;
    if (!enabled) {
      handle.classList.add("disabled");
      return handle;
    }

    handle.addEventListener("dragstart", (event) => {
      draggedId = todo.id;
      if (event.dataTransfer) {
        event.dataTransfer.setData("text/plain", String(todo.id));
        event.dataTransfer.effectAllowed = "move";
      }
      handle.closest("li")?.classList.add("dragging");
    });
    handle.addEventListener("dragend", clearDragState);
    return handle;
  }

  function bindDropTarget(row, todo) {
    row.addEventListener("dragover", (event) => {
      if (draggedId === null) return;
      event.preventDefault();
      row.classList.add("drag-over");
    });
    row.addEventListener("dragleave", () => {
      row.classList.remove("drag-over");
    });
    row.addEventListener("drop", (event) => {
      if (draggedId === null) return;
      event.preventDefault();
      const sourceId = draggedId;
      clearDragState();
      void reorderTodo(sourceId, todo.id);
    });
  }

  function renderRow(todo) {
    const row = doc.createElement("li");
    row.className = todo.done ? "todo done" : "todo";
    row.dataset.id = String(todo.id);

    const handle = renderHandle(todo);
    if (editingId === todo.id) {
      row.classList.add("editing");
      row.append(handle, renderEditor(todo));
      return row;
    }

    const toggle = doc.createElement("button");
    toggle.type = "button";
    toggle.className = "toggle";
    toggle.setAttribute("role", "checkbox");
    toggle.setAttribute("aria-checked", String(todo.done));
    toggle.setAttribute("aria-label", todo.title);
    toggle.addEventListener("click", () => {
      void toggleTodo(todo);
    });

    const title = doc.createElement("span");
    title.className = "title";
    if (todo.done) {
      const struck = doc.createElement("s");
      struck.textContent = todo.title;
      title.append(struck);
    } else {
      title.textContent = todo.title;
    }

    const edit = doc.createElement("button");
    edit.type = "button";
    edit.className = "edit";
    edit.textContent = "Edit";
    edit.addEventListener("click", () => {
      editingId = todo.id;
      clearError();
      render();
      const input = list.querySelector(`li[data-id="${todo.id}"] form.edit input`);
      input?.focus();
    });

    const remove = doc.createElement("button");
    remove.type = "button";
    remove.className = "delete";
    remove.textContent = "Delete";
    remove.addEventListener("click", () => {
      void deleteTodo(todo);
    });

    row.append(handle, toggle, title, edit, remove);
    if (filter === "all") bindDropTarget(row, todo);

    row.addEventListener("click", (event) => {
      if (event.target.closest?.(".toggle, .edit, .delete, .handle")) return;

      const selection = doc.getSelection?.();
      if (
        selection &&
        !selection.isCollapsed &&
        selection.toString().length > 0 &&
        selection.anchorNode &&
        row.contains(selection.anchorNode)
      ) {
        return;
      }

      void toggleTodo(todo);
    });

    return row;
  }

  function cancelEdit() {
    editingId = null;
    clearError();
    render();
  }

  function renderEditor(todo) {
    const form = doc.createElement("form");
    form.className = "edit";

    const input = doc.createElement("input");
    input.type = "text";
    input.name = "title";
    input.value = todo.title;
    input.setAttribute("aria-label", "Edit title");
    input.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !event.isComposing) {
        cancelEdit();
      }
    });

    const save = doc.createElement("button");
    save.type = "submit";
    save.textContent = "Save";

    const cancel = doc.createElement("button");
    cancel.type = "button";
    cancel.className = "cancel";
    cancel.textContent = "Cancel";
    cancel.addEventListener("click", cancelEdit);

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void saveEdit(todo, input.value);
    });

    form.append(input, save, cancel);
    return form;
  }

  function replaceTodo(updated) {
    const index = todos.findIndex((todo) => todo.id === updated.id);
    if (index !== -1) todos[index] = updated;
  }

  async function load() {
    try {
      const response = await request("/api/todos", undefined, "Could not load to-dos.");
      const body = await response.json();
      todos = Array.isArray(body.todos) ? body.todos : [];
      render();
    } catch (failure) {
      render();
      showError(errorMessage("Could not load to-dos.", failure));
    }
  }

  async function addTodo(value) {
    const title = value.trim();
    if (!title) return;

    try {
      clearError();
      const response = await request(
        "/api/todos",
        jsonOptions("POST", { title }),
        "Could not add the to-do.",
      );
      todos.push(await response.json());
      addInput.value = "";
      render();
    } catch (failure) {
      showError(errorMessage("Could not add the to-do.", failure));
    }
  }

  async function toggleTodo(todo) {
    try {
      clearError();
      const response = await request(
        `/api/todos/${todo.id}`,
        jsonOptions("PATCH", { done: !todo.done }),
        "Could not change the to-do.",
      );
      replaceTodo(await response.json());
      render();
    } catch (failure) {
      showError(errorMessage("Could not change the to-do.", failure));
    }
  }

  async function saveEdit(todo, value) {
    const title = value.trim();
    if (!title) return;

    try {
      clearError();
      const response = await request(
        `/api/todos/${todo.id}`,
        jsonOptions("PATCH", { title }),
        "Could not save the title.",
      );
      replaceTodo(await response.json());
      editingId = null;
      render();
    } catch (failure) {
      showError(errorMessage("Could not save the title.", failure));
    }
  }

  async function reorderTodo(sourceId, targetId) {
    const fromIndex = todos.findIndex((todo) => todo.id === sourceId);
    const toIndex = todos.findIndex((todo) => todo.id === targetId);
    if (fromIndex === -1 || toIndex === -1 || sourceId === targetId) return;

    const previous = todos.slice();
    const next = todos.slice();
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    todos = next;
    clearError();
    render();

    try {
      const response = await request(
        "/api/todos/order",
        jsonOptions("PUT", { ids: next.map((todo) => todo.id) }),
        "Could not reorder the to-dos.",
      );
      const body = await response.json();
      if (Array.isArray(body.todos)) todos = body.todos;
      render();
    } catch (failure) {
      todos = previous;
      render();
      showError(errorMessage("Could not reorder the to-dos.", failure));
    }
  }

  async function clearDoneTodos() {
    try {
      clearError();
      await request(
        "/api/todos/done",
        { method: "DELETE" },
        "Could not clear the done to-dos.",
      );
      todos = todos.filter((todo) => !todo.done);
      if (editingId !== null && !todos.some((todo) => todo.id === editingId)) {
        editingId = null;
      }
      render();
    } catch (failure) {
      showError(errorMessage("Could not clear the done to-dos.", failure));
    }
  }

  async function deleteTodo(todo) {
    try {
      clearError();
      await request(
        `/api/todos/${todo.id}`,
        { method: "DELETE" },
        "Could not delete the to-do.",
      );
      todos = todos.filter((one) => one.id !== todo.id);
      if (editingId === todo.id) editingId = null;
      render();
    } catch (failure) {
      showError(errorMessage("Could not delete the to-do.", failure));
    }
  }

  addForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void addTodo(addInput.value);
  });

  for (const button of filterButtons) {
    button.addEventListener("click", () => setFilter(button.dataset.filter));
  }

  clearDone.addEventListener("click", () => {
    void clearDoneTodos();
  });

  return {
    async start() {
      await load();
    },
  };
}
