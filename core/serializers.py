from rest_framework import serializers
from core.models import (
    Affiliations, Contact, Experience,
    FooterStat,
    Project,
    Skills
)


class ExperienceSerializer(serializers.ModelSerializer):
    id = serializers.UUIDField(source="public_id", read_only=True)

    year = serializers.SerializerMethodField()

    def get_year(self, obj):
        return '(TBA)' if obj.tba else f"({obj.year})" if obj.year is not None else ''

    class Meta:
        model = Experience
        fields = (
            'id',
            'year',
            'link',
            'tba',
            'credit'
        )


class AffiliationSerializer(serializers.ModelSerializer):
    id = serializers.UUIDField(source="public_id", read_only=True)

    class Meta:
        model = Affiliations
        fields = (
            'id',
            'affiliation',
            'link'
        )


class FooterStatSerializer(serializers.ModelSerializer):
    id = serializers.UUIDField(source="public_id", read_only=True)

    class Meta:
        model = FooterStat
        fields = (
            'id',
            'value',
            'label',
            'percent'
        )


class ProjectSerializer(serializers.ModelSerializer):
    uuid = serializers.UUIDField(source="public_id", read_only=True)
    id = serializers.UUIDField(source="public_id", read_only=True)

    class Meta:
        model = Project
        fields = (
            'id',
            'src',
            'title',
            'uuid'
        )


class ContactSerializer(serializers.ModelSerializer):
    id = serializers.UUIDField(source="public_id", read_only=True)

    class Meta:
        model = Contact
        extra_kwargs = {'message': {'max_length': 4000}}
        fields = (
            'id',
            'name',
            'email',
            'message'
        )

    def validate_name(self, name):
        if '\r' in name or '\n' in name:
            raise serializers.ValidationError('Enter your name on a single line.')
        return name


class SkillsSerializer(serializers.ModelSerializer):

    class Meta:
        model = Skills
        fields = (
            'game_development',
            'streaming',
            'voice_acting',
        )
