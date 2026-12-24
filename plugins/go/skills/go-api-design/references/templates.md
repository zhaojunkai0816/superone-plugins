# HTTP handler / 中间件 / 分页模板

> 按项目实际框架调整，标准库与 Chi 写法为主。模板是起点，不是要整套抄进项目。

## handler 骨架

```go
type IssueHandler struct {
    svc *IssueService
    log *slog.Logger
}

func NewIssueHandler(svc *IssueService, log *slog.Logger) *IssueHandler {
    return &IssueHandler{svc: svc, log: log}
}

type createIssueRequest struct {
    Title       string   `json:"title"`
    Description *string  `json:"description,omitempty"`
    LabelIDs    []string `json:"label_ids,omitempty"`
}

type issueResponse struct {
    ID        string `json:"id"`
    Title     string `json:"title"`
    CreatedAt string `json:"created_at"`
}

func (h *IssueHandler) Create(w http.ResponseWriter, r *http.Request) {
    var req createIssueRequest
    dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20))
    dec.DisallowUnknownFields()
    if err := dec.Decode(&req); err != nil {
        writeError(w, r, http.StatusBadRequest, "invalid_body", "invalid JSON body")
        return
    }
    if strings.TrimSpace(req.Title) == "" {
        writeError(w, r, http.StatusUnprocessableEntity, "title_required", "title is required")
        return
    }

    issue, err := h.svc.Create(r.Context(), CreateIssueInput{
        Title: req.Title, Description: req.Description, LabelIDs: req.LabelIDs,
    })
    if err != nil {
        h.writeServiceError(w, r, err)
        return
    }

    w.Header().Set("Location", "/api/v1/issues/"+issue.ID)
    writeJSON(w, http.StatusCreated, issueResponse{
        ID: issue.ID, Title: issue.Title, CreatedAt: issue.CreatedAt.UTC().Format(time.RFC3339),
    })
}
```

## 统一错误

```go
type errorBody struct {
    Error struct {
        Code      string `json:"code"`
        Message   string `json:"message"`
        RequestID string `json:"request_id,omitempty"`
    } `json:"error"`
}

func writeError(w http.ResponseWriter, r *http.Request, status int, code, msg string) {
    var body errorBody
    body.Error.Code = code
    body.Error.Message = msg
    body.Error.RequestID = requestIDFrom(r.Context())
    writeJSON(w, status, body)
}

func writeJSON(w http.ResponseWriter, status int, v any) {
    w.Header().Set("Content-Type", "application/json; charset=utf-8")
    w.WriteHeader(status)
    _ = json.NewEncoder(w).Encode(v)
}
```

service 错误映射集中在一处：

```go
func (h *IssueHandler) writeServiceError(w http.ResponseWriter, r *http.Request, err error) {
    switch {
    case errors.Is(err, ErrIssueNotFound):
        writeError(w, r, http.StatusNotFound, "issue_not_found", "issue not found")
    case errors.Is(err, ErrIssueConflict):
        writeError(w, r, http.StatusConflict, "issue_conflict", "issue was modified")
    case errors.Is(err, ErrInvalidInput):
        writeError(w, r, http.StatusUnprocessableEntity, "invalid_input", err.Error())
    default:
        h.log.ErrorContext(r.Context(), "handler failed", "err", err, "request_id", requestIDFrom(r.Context()))
        writeError(w, r, http.StatusInternalServerError, "internal_error", "internal error")
    }
}
```

## 分页

```go
type pageRequest struct {
    Cursor string
    Limit  int
}

func parsePage(r *http.Request) (pageRequest, error) {
    p := pageRequest{Limit: 20}
    if v := r.URL.Query().Get("limit"); v != "" {
        n, err := strconv.Atoi(v)
        if err != nil || n <= 0 {
            return p, fmt.Errorf("invalid limit")
        }
        p.Limit = min(n, 100)
    }
    p.Cursor = r.URL.Query().Get("cursor")
    return p, nil
}

type listResponse[T any] struct {
    Items      []T    `json:"items"`
    NextCursor string `json:"next_cursor,omitempty"`
}
```

游标编码与解码放在 store/service 层，handler 只透传字符串。

## 中间件

```go
func RequestID(next http.Handler) http.Handler {
    return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
        id := r.Header.Get("X-Request-ID")
        if id == "" {
            id = newRandomID()
        }
        w.Header().Set("X-Request-ID", id)
        next.ServeHTTP(w, r.WithContext(withRequestID(r.Context(), id)))
    })
}

func Recoverer(log *slog.Logger) func(http.Handler) http.Handler {
    return func(next http.Handler) http.Handler {
        return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
            defer func() {
                if rec := recover(); rec != nil {
                    log.ErrorContext(r.Context(), "panic", "panic", rec, "stack", string(debug.Stack()))
                    writeError(w, r, http.StatusInternalServerError, "internal_error", "internal error")
                }
            }()
            next.ServeHTTP(w, r)
        })
    }
}
```

## 优雅停机

```go
func run(ctx context.Context, addr string, h http.Handler, log *slog.Logger) error {
    srv := &http.Server{
        Addr:              addr,
        Handler:           h,
        ReadHeaderTimeout: 5 * time.Second,
        ReadTimeout:       30 * time.Second,
        WriteTimeout:      30 * time.Second,
        IdleTimeout:       2 * time.Minute,
    }
    errCh := make(chan error, 1)
    go func() {
        if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
            errCh <- err
        }
    }()
    select {
    case err := <-errCh:
        return err
    case <-ctx.Done():
    }
    shutdownCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
    defer cancel()
    return srv.Shutdown(shutdownCtx)
}
```

## Chi 路由分组

```go
r := chi.NewRouter()
r.Use(RequestID, RealIP, Logger(log), Recoverer(log), Timeout(30*time.Second))
r.Get("/healthz", health)

r.Route("/api/v1", func(r chi.Router) {
    r.Use(Auth(tokens))
    r.Route("/issues", func(r chi.Router) {
        r.Get("/", ih.List)
        r.Post("/", ih.Create)
        r.Route("/{issueID}", func(r chi.Router) {
            r.Get("/", ih.Get)
            r.Post("/", ih.Update)
            r.Post("/deletion", ih.Delete)
        })
    })
})
```
