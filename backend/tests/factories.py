import factory
from django.contrib.auth.models import User
from factory.django import DjangoModelFactory

from crewlybase.apps.accounts.models import Account, Token


class UserFactory(DjangoModelFactory):
    class Meta:
        model = User
        skip_postgeneration_save = True

    email = factory.Sequence(lambda n: f"user{n}@test.com")
    username = factory.LazyAttribute(lambda o: o.email)
    first_name = "Test"
    last_name = "User"
    password = factory.PostGenerationMethodCall("set_password", "securepass")

    @factory.post_generation
    def account(obj, create, extracted, **kwargs):
        if create:
            Account.objects.get_or_create(user=obj)
            obj.save()  # persist password hash set by PostGenerationMethodCall above


class TokenFactory(DjangoModelFactory):
    class Meta:
        model = Token
        skip_postgeneration_save = True

    user = factory.SubFactory(UserFactory)
