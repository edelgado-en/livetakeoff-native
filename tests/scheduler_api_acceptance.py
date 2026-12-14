import os, sys
from pathlib import Path
from datetime import timedelta, time
api_project = os.environ.get('LTO_API_PROJECT', str(Path(__file__).resolve().parents[2] / 'test/api.livetakeoff.com'))
sys.path.insert(0, api_project)
os.environ['DJANGO_SETTINGS_MODULE'] = 'livetakeoff.settings.dev'
import django
from django.conf import settings
assert settings.DATABASES['default']['HOST'] in ('localhost', '127.0.0.1')
settings.DATABASES['default']['TEST'] = {'NAME': 'test_lto_native_scheduler_acceptance'}
settings.DISABLE_EMAIL_NOTIFICATIONS = True
settings.DISABLE_SMS_NOTIFICATIONS = True
settings.PORTSIDE_WEBHOOK_ENABLED = False
settings.ALLOWED_HOSTS = ['localhost', '127.0.0.1', '10.0.2.2']
settings.CORS_ALLOWED_ORIGINS += ['http://localhost:3016', 'http://127.0.0.1:3016']
django.setup()
from django.test.utils import setup_databases
setup_databases(verbosity=0, interactive=False, keepdb=True)
assert settings.DATABASES['default']['NAME'] == 'test_lto_native_scheduler_acceptance'
from django.contrib.auth.models import User, Group
from api.models import UserProfile, Customer, CustomerSettings, Vendor
from scheduler import models as m
from scheduler.services import planning
from django.utils import timezone
from django.core.management import call_command
from api.email_util import EmailUtil
EmailUtil.send_email = lambda *args, **kwargs: None
users = {}
for name, roles, only, enabled, external in [
 ('qa-scheduler-only',['Project Managers'],True,True,False),
 ('qa-scheduler-plus',['Project Managers'],False,True,False),
 ('qa-scheduler-mixed',['Project Managers','Internal Coordinators'],False,True,False),
 ('qa-scheduler-coordinator',['Project Managers'],True,True,False),
 ('qa-scheduler-disabled',['Project Managers'],False,False,False),
 ('qa-scheduler-external',['Project Managers'],False,True,True),
 ('qa-scheduler-missing',['Project Managers'],True,True,False),
]:
 user, created=User.objects.get_or_create(username=name,defaults={'first_name':name.replace('qa-scheduler-','').title(),'last_name':'QA','email':name+'@example.invalid'})
 if created:
  user.set_password('Scheduler-Local-47!'); user.save()
  user.groups.set([Group.objects.get_or_create(name=role)[0] for role in roles])
  vendor=Vendor.objects.get_or_create(name='Fictional External Scheduler QA',defaults={'is_external':True})[0] if external else None
  UserProfile.objects.create(user=user,vendor=vendor,enable_scheduler_access=enabled,enable_scheduler_access_only=only,enable_scheduler_coordinator=name.endswith('coordinator'),email_notifications=False,sms_notifications=False)
 users[name]=user
coord=users['qa-scheduler-mixed']
m.Location.objects.get_or_create(name='QA RAMP',defaults={'timezone':'America/New_York','created_by':coord})
team,_=m.Team.objects.get_or_create(name='Fictional Ramp Team',defaults={'location':'QA RAMP','timezone':'America/New_York','created_by':coord})
m.TeamCoordinator.objects.get_or_create(team=team,user=users['qa-scheduler-coordinator'])
for name in ['qa-scheduler-only','qa-scheduler-plus','qa-scheduler-mixed','qa-scheduler-coordinator']:
 person,created=m.EmployeeProfile.objects.get_or_create(user=users[name],defaults={'employment_type':'part_time' if name.endswith('plus') else 'full_time','independent':True})
 m.TeamMembership.objects.get_or_create(employee=person,ended_at=None,defaults={'team':team})
 if created:
  m.AvailabilityPattern.objects.create(employee=person,weekdays={str(d):[{'start':None,'end':None}] for d in range(7)},approved_at=timezone.now(),approved_by=coord)
# Seed published shifts through the same preview/save/publish service as the UI.
from scheduler.services.common import review_token
from uuid import uuid4
start=timezone.localdate()+timedelta(days=1)
if not m.ScheduleEntry.objects.filter(date=start).exists():
 people=list(m.EmployeeProfile.objects.filter(user__username__in=['qa-scheduler-only','qa-scheduler-plus']))
 changes=[{'employee_id':p.pk,'team_id':team.pk,'date':str(start),'state':'work' if p.user.username.endswith('only') else 'off','start':'08:00' if p.user.username.endswith('only') else None,'end':'16:00' if p.user.username.endswith('only') else None,'note':'Fictional native acceptance shift','definition_ids':[]} for p in people]
 review,_=planning.preview(coord,changes)
 entries=planning.save_plan(coord,changes,review_token(coord,review),[w['key'] for w in review['warnings']])
 selected=[{'id':e.pk,'version':e.version} for e in entries]
 review,_=planning.publish_preview(coord,selected)
 planning.publish(coord,selected,review_token(coord,review),[w['key'] for w in review['warnings']],str(uuid4()))
print('Isolated native Scheduler acceptance API ready; external delivery disabled.',flush=True)
call_command('runserver','0.0.0.0:9016',use_reloader=False)
