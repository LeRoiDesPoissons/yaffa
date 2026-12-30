import { registerTranslations, setLocale } from '@leroidespoissons/yaffa/core';

export function initTranslations() {
  registerTranslations('en', {
    'nav.tasks': 'Tasks',
    'nav.analytics': 'Analytics',
    'nav.signIn': 'Sign In',
    'nav.signOut': 'Sign Out',
    'tasks.title': 'Task Board',
    'tasks.new': 'New Task',
    'tasks.search': 'Search tasks or tags...',
    'tasks.empty': 'No tasks match your current filter.',
    'tasks.all': 'All',
    'tasks.todo': 'To Do',
    'tasks.inProgress': 'In Progress',
    'tasks.done': 'Done',
    'analytics.title': 'Workspace Analytics',
    'analytics.ping': 'Ping WebSocket RPC'
  });

  registerTranslations('fr', {
    'nav.tasks': 'Tâches',
    'nav.analytics': 'Analytique',
    'nav.signIn': 'Connexion',
    'nav.signOut': 'Déconnexion',
    'tasks.title': 'Tableau des Tâches',
    'tasks.new': 'Nouvelle Tâche',
    'tasks.search': 'Rechercher des tâches ou tags...',
    'tasks.empty': 'Aucune tâche ne correspond au filtre.',
    'tasks.all': 'Toutes',
    'tasks.todo': 'À faire',
    'tasks.inProgress': 'En cours',
    'tasks.done': 'Terminées',
    'analytics.title': 'Analytique de l’espace',
    'analytics.ping': 'Ping RPC WebSocket'
  });

  setLocale('en');
}
