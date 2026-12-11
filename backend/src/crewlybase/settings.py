from pathlib import Path

from configurations import Configuration, values

BASE_DIR = Path(__file__).resolve().parent.parent.parent


class Base(Configuration):
    BASE_DIR = BASE_DIR

    INSTALLED_APPS = [
        "django.contrib.admin",
        "django.contrib.auth",
        "django.contrib.contenttypes",
        "django.contrib.sessions",
        "django.contrib.messages",
        "django.contrib.staticfiles",
        "corsheaders",
        "ninja",
        "crewlybase.apps.accounts",
        "crewlybase.apps.festivals",
        "crewlybase.apps.applications",
        "crewlybase.apps.scheduling",
        "crewlybase.apps.journal",
        "crewlybase.apps.messaging",
    ]

    MIDDLEWARE = [
        "django.middleware.security.SecurityMiddleware",
        "whitenoise.middleware.WhiteNoiseMiddleware",
        "corsheaders.middleware.CorsMiddleware",
        "django.contrib.sessions.middleware.SessionMiddleware",
        "django.middleware.locale.LocaleMiddleware",
        "django.middleware.common.CommonMiddleware",
        "django.middleware.csrf.CsrfViewMiddleware",
        "django.contrib.auth.middleware.AuthenticationMiddleware",
        "django.contrib.messages.middleware.MessageMiddleware",
        "django.middleware.clickjacking.XFrameOptionsMiddleware",
    ]

    ROOT_URLCONF = "crewlybase.urls"

    TEMPLATES = [
        {
            "BACKEND": "django.template.backends.django.DjangoTemplates",
            "DIRS": [],
            "APP_DIRS": True,
            "OPTIONS": {
                "context_processors": [
                    "django.template.context_processors.request",
                    "django.contrib.auth.context_processors.auth",
                    "django.contrib.messages.context_processors.messages",
                ],
            },
        },
    ]

    WSGI_APPLICATION = "crewlybase.wsgi.application"

    AUTH_PASSWORD_VALIDATORS = [
        {
            "NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"
        },
        {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
        {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
        {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
    ]

    LANGUAGE_CODE = "en"
    LANGUAGES = [
        ("en", "English"),
        ("fr", "Français"),
    ]
    LOCALE_PATHS = [BASE_DIR / "locale"]
    TIME_ZONE = "UTC"
    USE_I18N = True
    USE_TZ = True
    STATIC_URL = "static/"
    DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

    # Altcha proof-of-work captcha. Dev default here; Prod overrides the key.
    ALTCHA_HMAC_KEY = "dev-only-altcha-key"
    ALTCHA_MAX_NUMBER = 50000  # PoW ceiling — higher = harder, slower to solve
    ALTCHA_EXPIRY_MINUTES = 5

    LOGGING = {
        "version": 1,
        "disable_existing_loggers": False,
        "handlers": {
            "console": {"class": "logging.StreamHandler"},
        },
        "root": {"handlers": ["console"], "level": "INFO"},
        "loggers": {
            # Without this, Django swallows 500 tracebacks when DEBUG=False.
            "django.request": {
                "handlers": ["console"],
                "level": "ERROR",
                "propagate": False,
            },
        },
    }


class Dev(Base):
    SECRET_KEY = "django-insecure-dev-only-do-not-use-in-production"
    DEBUG = True
    ALLOWED_HOSTS = ["*"]

    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": BASE_DIR / "db.sqlite3",
        }
    }

    CORS_ALLOW_ALL_ORIGINS = True


class Prod(Base):
    SECRET_KEY = values.SecretValue()
    DEBUG = values.BooleanValue(False)
    ALLOWED_HOSTS = values.ListValue([])

    DATABASES = values.DatabaseURLValue()

    CORS_ALLOWED_ORIGINS = values.ListValue([])
    STATIC_ROOT = values.Value("/app/staticfiles")
    ALTCHA_HMAC_KEY = values.SecretValue()

    # Behind Traefik: TLS terminated at the proxy, forwarded as HTTP.
    # Without this Django thinks it's HTTP → CSRF referer check fails on HTTPS.
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    # Full https:// origins (scheme required since Django 4). e.g.
    # DJANGO_CSRF_TRUSTED_ORIGINS=https://api.crewlybase.famelart.fr,https://crewlybase.famelart.fr
    CSRF_TRUSTED_ORIGINS = values.ListValue([])
