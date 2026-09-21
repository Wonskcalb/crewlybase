{{/*
Chart fullname, used as prefix for all resource names.
*/}}
{{- define "crewlybase.fullname" -}}
{{- .Release.Name }}
{{- end }}

{{/*
Common labels.
*/}}
{{- define "crewlybase.labels" -}}
app.kubernetes.io/part-of: crewlybase
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ .Chart.Name }}-{{ .Chart.Version }}
{{- end }}

{{- define "crewlybase.backend.selectorLabels" -}}
app.kubernetes.io/name: {{ include "crewlybase.fullname" . }}-backend
{{- end }}

{{- define "crewlybase.frontend.selectorLabels" -}}
app.kubernetes.io/name: {{ include "crewlybase.fullname" . }}-frontend
{{- end }}

{{/*
Name of the Secret holding backend credentials (SECRET_KEY, ALTCHA_HMAC_KEY).
*/}}
{{- define "crewlybase.backend.secretName" -}}
{{- if .Values.backend.secrets.existingSecret -}}
{{ .Values.backend.secrets.existingSecret }}
{{- else -}}
{{ include "crewlybase.fullname" . }}-backend
{{- end -}}
{{- end }}

{{/*
Name + key of the Secret holding the postgresql password, as set by the
Bitnami postgresql subchart (auth.username set -> key "password").
*/}}
{{- define "crewlybase.postgresql.secretName" -}}
{{ include "crewlybase.fullname" . }}-postgresql
{{- end }}

{{/*
Env vars shared by the backend Deployment and the migrate Job: Django
settings + individual DB connection parts. DATABASE_URL itself is assembled
at container start (see crewlybase.backend.entrypoint) since it can't be
composed from two separate secretKeyRef sources as a single env value.
*/}}
{{- define "crewlybase.backend.env" -}}
- name: DJANGO_CONFIGURATION
  value: {{ .Values.backend.env.djangoConfiguration | quote }}
- name: DJANGO_ALLOWED_HOSTS
  value: {{ join "," .Values.backend.env.allowedHosts | quote }}
- name: DJANGO_CORS_ALLOWED_ORIGINS
  value: {{ join "," .Values.backend.env.corsAllowedOrigins | quote }}
- name: DJANGO_CSRF_TRUSTED_ORIGINS
  value: {{ join "," .Values.backend.env.csrfTrustedOrigins | quote }}
- name: DJANGO_SECRET_KEY
  valueFrom:
    secretKeyRef:
      name: {{ include "crewlybase.backend.secretName" . }}
      key: secret-key
- name: DJANGO_ALTCHA_HMAC_KEY
  valueFrom:
    secretKeyRef:
      name: {{ include "crewlybase.backend.secretName" . }}
      key: altcha-hmac-key
{{- if .Values.postgresql.enabled }}
- name: DB_HOST
  value: {{ include "crewlybase.fullname" . }}-postgresql
- name: DB_PORT
  value: "5432"
- name: DB_NAME
  value: {{ .Values.postgresql.auth.database | quote }}
- name: DB_USER
  value: {{ .Values.postgresql.auth.username | quote }}
- name: DB_PASSWORD
  valueFrom:
    secretKeyRef:
      name: {{ include "crewlybase.postgresql.secretName" . }}
      key: password
{{- end }}
{{- end }}

{{/*
Shell entrypoint: assembles DATABASE_URL from the DB_* parts above (env-var
substitution happens in-shell, not at Helm render time), then execs the
given command.
*/}}
{{- define "crewlybase.backend.entrypoint" -}}
export DATABASE_URL="postgres://${DB_USER}:${DB_PASSWORD}@${DB_HOST}:${DB_PORT}/${DB_NAME}"
{{ . }}
{{- end }}
